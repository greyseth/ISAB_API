const express = require("express");
const authenticateToken = require("../middlewares/authenticateToken");
const handleError = require("../utils/handleError");
const client = require("../utils/db");
const requireParams = require("../middlewares/requireParams");
const authenticateTokenOptional = require("../middlewares/authenticateTokenOptional");
const storage = require("../utils/storage");
const multer = require("multer");
const requireParamsAfter = require("../middlewares/requireParamsAfter");
const router = express.Router();

router.get(
  "/resume{/:id_user}",
  authenticateTokenOptional,
  async (req, res) => {
    try {
      let resume = await client.query(
        `SELECT resume.*, media.filename AS picture FROM resume LEFT JOIN media ON media.id_media = resume.picture WHERE id_user = $1 GROUP BY resume.id_resume, media.id_media;`,
        [req.params.id_user ?? req.id_user],
      );

      if (resume.rows.length < 1) return res.sendStatus(404);
      resume = resume.rows[0];

      const education = await client.query(
        `SELECT * FROM resume_education WHERE id_resume = $1;`,
        [resume.id_resume],
      );
      resume = { ...resume, education: education.rows };

      const experience = await client.query(
        `
        SELECT resume_experience.*, STRING_AGG(DISTINCT resume_experience_skill.skill_name, ',') AS skills
        FROM resume_experience
        JOIN resume_experience_skill ON resume_experience_skill.id_resume_experience = resume_experience.id_resume_experience
        WHERE id_resume = $1
        GROUP BY resume_experience.id_resume_experience;
      `,
        [resume.id_resume],
      );
      resume = {
        ...resume,
        experience: experience.rows.map((e) => ({
          ...e,
          skills: e.skills.split(","),
        })),
      };

      res.status(200).json(resume);
    } catch (e) {
      handleError(res, e);
    }
  },
);

router.get(
  "/schedule{/:id_user}",
  authenticateTokenOptional,
  async (req, res) => {
    try {
      const schedule = await client.query(
        `
      SELECT time.*
      FROM resume
        JOIN schedule_time time ON time.id_schedule = resume.id_schedule
      WHERE resume.id_user = $1
      GROUP BY time.id_schedule, time.time, time.day, time.status;
      `,
        [req.params.id_user ?? req.id_user],
      );

      res.status(200).json(schedule.rows);
    } catch (e) {
      handleError(res, e);
    }
  },
);

// verifies the auth token and gets your pfp
router.get("/validate", authenticateToken, async (req, res) => {
  try {
    const user = await client.query(
      `
        SELECT
         	u.id_user, media.filename AS picture, u.nim IS NOT NULL AS is_student
        FROM "user" u
         	LEFT JOIN resume ON resume.id_user = u.id_user
         	LEFT JOIN media ON media.id_media = resume.picture
        WHERE u.id_user = $1
        GROUP BY u.id_user, media.id_media;
      `,
      [req.id_user],
    );

    if (user.rows.length < 1) return res.sendStatus(404);
    res.status(200).json(user.rows[0]);
  } catch (e) {
    handleError(res, e);
  }
});

router.get("/{:id_user}", authenticateTokenOptional, async (req, res) => {
  try {
    const profile = await client.query(
      `
        SELECT first_name, last_name, email, phone, date_created FROM "user" WHERE id_user = $1
      `,
      [req.params.id_user ?? req.id_user],
    );

    res.status(200).json(profile.rows[0]);
  } catch (e) {
    handleError(res, e);
  }
});

// Creates schedule for self
router.post(
  "/schedule",
  authenticateToken,
  requireParams(["schedule"]),
  async (req, res) => {
    try {
      await client.query("BEGIN");

      let id_schedule = await client.query(
        "SELECT get_or_create_schedule($1)",
        [req.id_user],
      );

      id_schedule = id_schedule.rows[0].get_or_create_schedule;

      await client.query(
        `
          INSERT INTO schedule_time(id_schedule, day, time, status)
          SELECT
            $1,
            time.day, time.time, time.status
          FROM jsonb_to_recordset($2::jsonb)
          AS time(day TEXT, time TEXT, status INTEGER)
        `,
        [id_schedule, req.body.schedule],
      );

      await client.query("COMMIT");
      res.status(201).json({ id_schedule: id_schedule });
    } catch (e) {
      await client.query("ROLLBACK");
      handleError(res, e);
    }
  },
);

// updates profile data
const upload = multer({ storage: storage });
router.put(
  "/",
  authenticateToken,
  upload.fields([{ name: "profile", maxCount: 1 }]),
  async (req, res) => {
    try {
      await client.query("BEGIN");

      const result = await client.query(
        `SELECT nim FROM "user" WHERE id_user = $1`,
        [req.id_user],
      );

      if (result.rows.length === 0) {
        await client.query("ROLLBACK");
        return res.sendStatus(404);
      }

      const isStudent = !!result.rows[0].nim;

      if (isStudent) {
        const required = ["email", "address", "description", "date_of_birth"];

        const missing = required.filter(
          (param) => req.body[param] === undefined,
        );

        if (missing.length) {
          await client.query("ROLLBACK");
          return res.status(400).json({
            message: "Missing required parameters",
            missing,
          });
        }

        const filename = req.files?.profile?.[0]?.filename ?? null;
        const updateParams = [
          req.body.email,
          req.body.address,
          req.body.description,
          req.body.date_of_birth,
          req.id_user,
        ];
        if (filename) updateParams.push(filename);
        await client.query(
          `
            ${
              filename
                ? `WITH image_insert AS (
                INSERT INTO media(filename, owner) VALUES($6, $5)
                RETURNING id_media
              )`
                : ""
            }
            UPDATE resume SET
              personal_email = $1,
              address = $2,
              ${filename ? "picture = image_insert.id_media," : ""}
              description = $3,
              date_of_birth = $4
            ${filename ? "FROM image_insert" : ""}
            WHERE resume.id_user = $5;
          `,
          updateParams,
        );
      } else {
        const required = ["first_name", "last_name", "email", "phone"];

        const missing = required.filter(
          (param) => req.body[param] === undefined,
        );

        if (missing.length) {
          await client.query("ROLLBACK");
          return res.status(400).json({
            message: "Missing required parameters",
            missing,
          });
        }

        await client.query(
          `
            UPDATE "user" SET
              first_name = $1,
              last_name = $2,
              email = $3,
              phone = $4
            WHERE id_user = $5;
          `,
          [
            req.body.first_name,
            req.body.last_name,
            req.body.email,
            req.body.phone,
            req.id_user,
          ],
        );
      }

      await client.query(
        `UPDATE "user" SET date_updated = NOW() WHERE id_user = $1`,
        [req.id_user],
      );

      await client.query("COMMIT");
      return res.sendStatus(200);
    } catch (e) {
      await client.query("ROLLBACK");
      handleError(res, e);
    }
  },
);

module.exports = router;
