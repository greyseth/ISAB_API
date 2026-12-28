const express = require("express");
const authenticateToken = require("../middlewares/authenticateToken");
const requireParams = require("../middlewares/requireParams");
const handleError = require("../utils/handleError");
const client = require("../utils/db");
const authenticateTokenOptional = require("../middlewares/authenticateTokenOptional");
const sendEmail = require("../utils/emailUtil");
const { recommend } = require("../utils/recommender");
const router = express.Router();

// for the home page
router.post("/search", authenticateToken, async (req, res) => {
  // optional params: search (string)
  // select: id_job, name, salary, company name, location, type, skills, date_created,
  //         working_days (days of the week the job's schedule has times on),
  //         has_applied, and for the recommender: recommended, match_score, matched_skills

  try {
    const jobs = await client.query(
      `
        SELECT
          job.id_job, job.role, job.salary, job.location, job.work_type, job.date_created,
          c.name AS company_name,
          STRING_AGG(DISTINCT skill.skill_name, ',') AS skills, COUNT(DISTINCT skill.skill_name) AS skill_count,
          ARRAY_AGG(DISTINCT skill.skill_name) AS skill_list,
          COUNT(DISTINCT app.id_application) AS has_applied,
          COUNT(DISTINCT LOWER(st.day)) AS working_days
        FROM job
          JOIN company c ON c.id_company = job.id_company
          JOIN job_skill skill ON skill.id_job = job.id_job
          LEFT JOIN application app ON app.id_job = job.id_job AND app.id_user = $1
          LEFT JOIN schedule_time st ON st.id_schedule = job.id_schedule
        WHERE job.role ILIKE $2
        GROUP BY job.id_job, c.id_company;
      `,
      [req.id_user, `%${req.body?.search ?? ""}%`],
    );

    // skills and wanted job titles of the user's resume (empty for users without one)
    const resume = await client.query(
      `
        SELECT
          ARRAY(SELECT rs.skill_name FROM resume_skill rs WHERE rs.id_resume = r.id_resume)
          || ARRAY(
            SELECT es.skill_name
            FROM resume_experience e
              JOIN resume_experience_skill es ON es.id_resume_experience = e.id_resume_experience
            WHERE e.id_resume = r.id_resume
          ) AS skills,
          ARRAY(SELECT rt.title FROM resume_title rt WHERE rt.id_resume = r.id_resume) AS titles
        FROM resume r
        WHERE r.id_user = $1;
      `,
      [req.id_user],
    );

    const results = recommend(jobs.rows, resume.rows[0]).map((job) => {
      const { skill_list, ...rest } = job; // only needed for the recommender
      return rest;
    });

    res.status(200).json(results);
  } catch (e) {
    handleError(res, e);
  }
});

router.post("/apply/:id_job", authenticateToken, async (req, res) => {
  try {
    // verify user is student
    const isStudent = await client.query(
      `SELECT nim FROM "user" WHERE id_user = $1;`,
      [req.id_user],
    );
    if (isStudent.rows.length < 1) return res.sendStatus(404);
    if (!isStudent.rows[0].nim) return res.sendStatus(401);

    // verify job is still accepting and user hasn't already applied
    const isAccepting = await client.query(
      `SELECT job.accepting_status, COUNT(application.id_application) AS has_applied
      FROM job LEFT JOIN application ON application.id_job = job.id_job AND application.id_user = $1
      WHERE job.id_job = $2 GROUP BY job.id_job;`,
      [req.id_user, req.params.id_job],
    );
    if (isAccepting.rows.length < 1) return res.sendStatus(404);
    if (
      !isAccepting.rows[0].accepting_status ||
      parseInt(isAccepting.rows[0].has_applied)
    )
      return res.sendStatus(401);

    // apply with resume
    await client.query(
      `
        INSERT INTO application(id_user, id_job, accepted, date_created)
        VALUES($1, $2, FALSE, NOW());
      `,
      [req.id_user, req.params.id_job],
    );

    return res.sendStatus(201);
  } catch (e) {
    handleError(res, e);
  }
});

router.post(
  "/",
  authenticateToken,
  requireParams([
    "id_company",
    "role",
    "salary",
    "location",
    "description",
    "published",
    "work_type",
    "schedule", // array of objects containing the schedule times
    "skill", // array of strings containing skill names
  ]),
  async (req, res) => {
    try {
      await client.query("BEGIN");

      // Creates schedule table
      const schedule = await client.query(
        `
          WITH new_schedule AS (
            INSERT INTO schedule DEFAULT VALUES
            RETURNING id_schedule
          ),
          insert_times AS (
            INSERT INTO schedule_time (id_schedule, day, time, status)
            SELECT
              new_schedule.id_schedule,
              time.day, time.time, time.status
            FROM new_schedule
            CROSS JOIN jsonb_to_recordset($1::jsonb)
            AS time(day TEXT, time TEXT, status INTEGER)
          )
          SELECT id_schedule FROM new_schedule;
        `,
        [req.body.schedule],
      );

      if (schedule.rows.length < 1)
        return res.status(500).json({ error: "failed to create schedule" });
      const id_schedule = schedule.rows[0].id_schedule;

      const job = await client.query(
        `
          INSERT INTO job(id_company, role, salary, location, description, accepting_status, published, work_type, date_created, date_updated, id_schedule)
          VALUES ($1, $2, $3, $4, $5, TRUE, $6, $7, NOW(), NOW(), $8)
          RETURNING id_job;
        `,
        [
          req.body.id_company,
          req.body.role,
          parseInt(req.body.salary),
          req.body.location,
          req.body.description,
          req.body.published ? true : false,
          req.body.work_type,
          id_schedule,
        ],
      );

      if (job.rows.length < 1) return res.sendStatus(500);
      const id_job = job.rows[0].id_job;

      await client.query(
        `
          INSERT INTO job_skill(id_job, skill_name)
          SELECT $1, skill
          FROM UNNEST($2::text[]) AS skill;
        `,
        [id_job, JSON.parse(req.body.skill)],
      );

      await client.query("COMMIT");
      res.status(201).json({ id_job: id_job });

      // Sends mail to users
      let users = await client.query(
        `SELECT email FROM "user" WHERE nim IS NOT NULL AND no_mail = FALSE;`,
      );
      users = users.rows.map((u) => u.email);

      let jobDetails = await client.query(
        `
        SELECT job.id_job, job.role AS roleName, company.name AS companyName
        FROM job
        LEFT JOIN company ON company.id_company = job.id_company
        WHERE job.id_job = $1
        GROUP BY job.id_job, company.id_company;
        `,
        [id_job],
      );
      jobDetails = jobDetails.rows[0];

      sendEmail(
        users,
        "ISAB New Job Posting",
        `
          <h1>Looking for a new opportunity?</h1><br>
          <p>A new open job has just been posted!</p><br>
          <p><span style="font-size: 1.3rem; font-weight: bold;">$roleName$</span> at $companyName$</p>
          <a href="$url$">Visit job page</a>
        `,
        {
          roleName: jobDetails.rolename,
          companyName: jobDetails.companyname,
          url: `${process.env.GMAIL_URL}/job/${jobDetails.id_job}`,
        },
        (error, info) => {
          if (error) {
            console.error("FAILED TO BROADCAST JOB");
            console.error(error);
          } else {
            console.log("BROADCASTED EMAIL");
            console.log(info);
          }
        },
      );
    } catch (e) {
      await client.query("ROLLBACK");
      handleError(res, e);
    }
  },
);

router.get("/:id_job", authenticateTokenOptional, async (req, res) => {
  try {
    let job = await client.query(
      `
        SELECT
          job.*,
          c.id_company, c.name AS company_name, c.description AS company_description, c.founded_date AS company_founded_date, c.website_url AS company_website, c.address AS company_address, c.date_created AS company_date_created, c.date_updated AS company_date_updated,
          COUNT(DISTINCT application.id_application) AS has_applied
        FROM job
        LEFT JOIN company c ON c.id_company = job.id_company
        LEFT JOIN application ON application.id_job = job.id_job AND application.id_user = $1
        WHERE job.id_job = $2
        GROUP BY job.id_job, c.id_company;
      `,
      [req.id_user ?? -1, req.params.id_job],
    );
    if (job.rows.length < 1) return res.sendStatus(404);

    job = job.rows[0];
    jobCompany = {};
    Object.keys(job).forEach((k) => {
      if (k.startsWith("company_")) {
        jobCompany[k] = job[k];
        delete job[k];
      }
    });

    job = { ...job, company_details: jobCompany };

    let skills = await client.query(
      `SELECT skill_name FROM job_skill WHERE id_job = $1;`,
      [req.params.id_job],
    );
    skills = skills.rows.map((s) => s.skill_name);
    job = { ...job, skills: skills };

    res.status(200).json(job);
  } catch (e) {
    handleError(res, e);
  }
});

router.get("/:id_job/schedule", async (req, res) => {
  try {
    const scheduleTimes = await client.query(
      `
        SELECT st.*
        FROM job
        JOIN schedule s ON s.id_schedule = job.id_schedule
        JOIN schedule_time st ON st.id_schedule = s.id_schedule
        WHERE job.id_job = $1
        GROUP BY st.id_schedule, st.time, st.day, st.status;
      `,
      [req.params.id_job],
    );

    res.status(200).json(scheduleTimes.rows);
  } catch (e) {
    handleError(res, e);
  }
});

module.exports = router;
