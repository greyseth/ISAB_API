const express = require("express");
const authenticateToken = require("../middlewares/authenticateToken");
const client = require("../utils/db");
const multer = require("multer");
const storage = require("../utils/storage");
const handleError = require("../utils/handleError");
const router = express.Router();

// optional personal links saved in the resume table (step 1)
const LINK_FIELDS = [
  "linkedin_url",
  "x_url",
  "instagram_url",
  "youtube_url",
  "website_url",
];

// "" / missing -> null, a valid http(s) link -> the link, anything else -> undefined
function cleanLink(value) {
  if (typeof value !== "string" || value.trim() === "") return null;

  const link = value.trim();
  if (link.length > 300) return undefined;
  try {
    const url = new URL(link);
    return url.protocol === "http:" || url.protocol === "https:" ? link : undefined;
  } catch {
    return undefined;
  }
}

const upload = multer({ storage: storage });

// GET methods
router.get("/progress", authenticateToken, async (req, res) => {
  // return user setup progress
  const result = await client.query(
    `
      SELECT u.nim, u.setup_progress, resume.id_resume
      FROM "user" u
      LEFT JOIN resume ON resume.id_user = u.id_user
      WHERE u.id_user = $1
      GROUP BY u.id_user, resume.id_resume;
    `,
    [req.id_user],
  );

  if (result.rows.length < 1 || !result.rows[0].nim) return res.sendStatus(400);
  res.status(200).json({
    setup_progress: result.rows[0].setup_progress,
    id_resume: result.rows[0].id_resume,
  });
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
      await client.query(
        `UPDATE "user" SET setup_progress = $1 WHERE id_user = $2;`,
        [step, req.id_user],
      );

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
          //
          console.log(req.files);

          let mediaResponse = undefined;
          if (req.files.profile != undefined) {
            // Creates table entry for the uploaded picture
            mediaResponse = await client.query(
              `
                INSERT INTO media(filename, owner, date_uploaded)
                  VALUES($1, $2, NOW())
                RETURNING id_media;
              `,
              [req.files.profile[0].filename, req.id_user],
            );
          }

          // personal links (all optional): empty -> null, anything else must be an http(s) link
          const links = {};
          for (const field of LINK_FIELDS) {
            const link = cleanLink(req.body[field]);
            if (link === undefined) {
              await client.query("ROLLBACK");
              return res.status(422).json({ error: `Invalid link: ${field}` });
            }
            links[field] = link;
          }

          // updates resume details
          await client.query(
            `
              UPDATE resume
                SET personal_email = $1, address = $2, picture = $3, description = $4, date_of_birth = $5,
                  linkedin_url = $6, x_url = $7, instagram_url = $8, youtube_url = $9, website_url = $10
              WHERE id_resume = $11;
            `,
            [
              req.body.email,
              req.body.address,
              !mediaResponse ? null : mediaResponse.rows[0].id_media,
              req.body.description,
              req.body.date_of_birth,
              links.linkedin_url,
              links.x_url,
              links.instagram_url,
              links.youtube_url,
              links.website_url,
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
          // Params: {
          //   experience: [
          //    {institution, type, role, description, location, start_date, end_date, skills: '[]'}
          //   ]
          // }

          let experience = req.body.experience
            ? JSON.parse(req.body.experience)
            : [];
          if (experience.length < 1) return res.sendStatus(401);

          let experienceQuery = "";
          let experienceArray = [];

          let countExp = 1;
          experience.forEach((e, i) => {
            experienceArray.push(req.body.id_resume);
            experienceQuery += "(";

            experienceQuery += `$${countExp},`;
            countExp++;
            Object.keys(e).forEach((k, ii) => {
              if (k !== "skills") {
                // skills will be handled in a separate part
                experienceArray.push(e[k]);
                experienceQuery += `$${countExp}${ii < Object.keys(e).length - 2 ? "," : ""}`;
                countExp++;
              }
            });

            experienceQuery += `)${i < experience.length - 1 ? "," : ""}`;
          });

          await client.query("BEGIN");
          // insert resume_experience
          const resumeExperienceInsert = await client.query(
            `
              INSERT INTO resume_experience(id_resume, institution, type, role, description, location, start_date, end_date)
              VALUES ${experienceQuery}
              RETURNING id_resume_experience;
            `,
            experienceArray,
          );

          experience = experience.map((e, i) => ({
            ...e,
            id_resume_experience:
              resumeExperienceInsert.rows[i].id_resume_experience,
          }));

          // insert each individual skill for every resume_experience
          let expSkillQuery = "";
          let expSkillArray = [];
          let expSkillCount = 1;
          experience.forEach((e, i) => {
            const skills = e.skills ? JSON.parse(e.skills) : [];
            if (skills.length > 0) {
              skills.forEach((s, ii) => {
                expSkillQuery += `($${expSkillCount},`;
                expSkillArray.push(e.id_resume_experience);
                expSkillCount++;

                expSkillQuery += `$${expSkillCount})${ii < skills.length - 1 || i < experience.length - 1 ? "," : ""}`;
                expSkillArray.push(s);
                expSkillCount++;
              });
            }
          });

          await client.query(
            `
              INSERT INTO resume_experience_skill(id_resume_experience, skill_name)
              VALUES ${expSkillQuery}
              ON CONFLICT DO NOTHING;
            `,
            expSkillArray,
          );

          await client.query("COMMIT");
          res.sendStatus(201);

          break;
      }
    } catch (err) {
      handleError(res, err);
      await client.query("ROLLBACK");
    }
  },
);

module.exports = router;
