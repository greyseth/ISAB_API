const express = require("express");
const authenticateToken = require("../middlewares/authenticateToken");
const client = require("../utils/db");
const multer = require("multer");
const storage = require("../utils/storage");
const handleError = require("../utils/handleError");
const router = express.Router();

const upload = multer({ storage: storage });

// GET methods
router.get("/progress", authenticateToken, async (req, res) => {
  // return user setup progress
  // TODO: return the user's id_resume if progress is at least 1
  const result = await client.query(
    `SELECT nim, setup_progress FROM "user" WHERE id_user = $1;`,
    [req.id_user],
  );

  if (result.rows.length < 1 || !result.rows[0].nim) return res.sendStatus(400);
  res.status(200).json({ setup_progress: result.rows[0].setup_progress });
});

// POST methods
router.post(
  "/:step",
  authenticateToken,
  upload.fields([
    { name: "profile", maxCount: 1 },
    { name: "experience_media", maxCount: 10 },
  ]),
  async (req, res) => {
    // step 1 - personal details
    // step 2 - education
    // step 3 - work experience
    // step 4 - projects

    const step = parseInt(req.params.step);
    if (step === NaN)
      return res.status(422).json({ error: "Invalid step parameter" });
    if (step < 0 || step > 4)
      return res.status(404).json({ error: "Invalid step count" });

    try {
      await client.query("BEGIN");

      // sets up the resume table entry
      const response = await client.query(
        `
          WITH ins AS (
            INSERT INTO resume(id_user)
            VALUES($1)
            ON CONFLICT (id_user) DO NOTHING
            RETURNING id_resume
          )
          SELECT id_resume FROM ins
          UNION ALL
          SELECT id_resume FROM resume WHERE id_user = $1
          LIMIT 1;
        `,
        [req.id_user],
      );

      const id_resume = response.rows[0].id_resume;
      switch (step) {
        case 1:
          // Params: DoB, Address, description, [title], [skill], picture

          let mediaResponse = undefined;
          if (req.file != undefined) {
            // Creates table entry for the uploaded picture
            mediaResponse = await client.query(
              `
                INSERT INTO media(filename, owner, date_uploaded)
                  VALUES($1, $2, NOW())
                RETURNING id_media;
              `,
              [req.file.filename, req.id_user],
            );
          }

          // updates resume details
          await client.query(
            `
              UPDATE resume
                SET personal_email = $1, address = $2, picture = $3, description = $4, date_of_birth = $5
              WHERE id_resume = $6;
            `,
            [
              req.body.email,
              req.body.address,
              !mediaResponse ? null : mediaResponse.rows[0].id_media,
              req.body.description,
              req.body.date_of_birth,
              id_resume,
            ],
          );

          // adds rows to title
          const title = !req.body.title ? [] : JSON.parse(req.body.title);
          let titleQuery = "";
          title.forEach(
            (_, i) =>
              (titleQuery += `(${id_resume}, $${i + 1})${i < title.length - 1 ? "," : ""}`),
          );

          await client.query(
            `
              INSERT INTO resume_title(id_resume, title)
              VALUES ${titleQuery}
              ON CONFLICT DO NOTHING;
            `,
            title,
          );

          // adds rows to skill
          const skill = !req.body.title ? [] : JSON.parse(req.body.skill);
          let skillQuery = "";
          skill.forEach(
            (_, i) =>
              (skillQuery += `(${id_resume}, $${i + 1})${i < skill.length - 1 ? "," : ""}`),
          );
          console.log(skillQuery);
          await client.query(
            `
              INSERT INTO resume_skill(id_resume, skill_name)
              VALUES ${skillQuery}
              ON CONFLICT DO NOTHING;
            `,
            skill,
          );

          await client.query("COMMIT");
          res.sendStatus(201);
          break;
        case 2:
          // Params:
          // education =
          // [
          // {
          //    institution,
          //    level,
          //    start_date,
          //    end_date
          // },
          // ...
          // ],
          // id_resume: 0

          const education = req.body.education
            ? JSON.parse(req.body.education)
            : [];
          if (education.length < 1 || !req.body.id_resume)
            return sendStatus(400);

          const verifyResponse = await client.query(
            `SELECT id_resume FROM resume WHERE id_user = $1 AND id_resume = $2;`,
            [req.id_user, parseInt(req.body.id_resume)],
          );

          if (verifyResponse.rows.length < 1) return res.sendStatus(404);

          let eduQuery = "";
          let eduArray = [];

          let count = 1;
          education.forEach((e, i) => {
            eduArray.push(req.body.id_resume);
            eduQuery += "(";

            eduQuery += `$${count},`;
            count++;
            Object.keys(e).forEach((k, ii) => {
              eduArray.push(e[k]);
              eduQuery += `$${count}${ii < Object.keys(e).length - 1 ? "," : ""}`;
              count++;
            });

            eduQuery += `)${i < education.length - 1 ? "," : ""}`;
          });

          await client.query(
            `
              INSERT INTO resume_education(id_resume, institution, level, start_date, end_date)
              VALUES ${eduQuery};
            `,
            eduArray,
          );

          await client.query("COMMIT");
          res.sendStatus(201);

          break;
        case 3:
          // TODO: Create job experience setup endpoint

          break;
        case 4:
          break;
      }
    } catch (err) {
      handleError(res, err);
      await client.query("ROLLBACK");
    }
  },
);

module.exports = router;
