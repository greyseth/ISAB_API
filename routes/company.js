const express = require("express");
const authenticateToken = require("../middlewares/authenticateToken");
const client = require("../utils/db");
const handleError = require("../utils/handleError");
const requireParams = require("../middlewares/requireParams");
const router = express.Router();

// Self get
router.get("/", authenticateToken, async (req, res) => {
  try {
    const myCompany = await client.query(
      `SELECT * FROM company WHERE id_owner = $1`,
      [req.id_user],
    );
    if (myCompany.rows.length < 1) return res.status(200).json([]);
    res.status(200).json(myCompany.rows[0]);
  } catch (e) {
    handleError(res, e);
  }
});

// Self post
router.post(
  "/",
  authenticateToken,
  requireParams([
    "name",
    "description",
    "founded_date",
    /* website_url, */
    "address",
  ]),
  async (req, res) => {
    try {
      await client.query(
        `
          INSERT INTO company(name, description, founded_date, website_url, address, id_owner, date_created, date_updated)
          VALUES ($1, $2, $3, $4, $5, $6, NOW(), NOW());
        `,
        [
          req.body.name,
          req.body.description,
          req.body.founded_date,
          req.body.website_url ?? "",
          req.body.address,
          req.id_user,
        ],
      );

      res.sendStatus(201);
    } catch (e) {
      handleError(res, e);
    }
  },
);

router.put(
  "/",
  authenticateToken,
  requireParams([
    "name",
    "description",
    "founded_date",
    "website_url",
    "address",
  ]),
  async (req, res) => {
    try {
      console.log(req.body);
      const update = await client.query(
        `
          WITH company_data AS (
            SELECT id_company
            FROM company
            WHERE id_owner = $6
          )
          UPDATE company
          SET name = $1, description = $2, founded_date = $3, website_url = $4, address = $5, date_updated = NOW()
          FROM company_data
          WHERE company.id_company = company_data.id_company
          RETURNING company.*;
        `,
        [
          req.body.name,
          req.body.description,
          req.body.founded_date,
          req.body.website_url,
          req.body.address,
          req.id_user,
        ],
      );

      console.log(update);

      res.sendStatus(201);
    } catch (e) {
      handleError(res, e);
    }
  },
);

router.get("/application", authenticateToken, async (req, res) => {
  try {
    // get company id
    const company = await client.query(
      `SELECT id_company FROM company WHERE id_owner = $1;`,
      [req.id_user],
    );
    if (company.rows.length < 1) return res.sendStatus(404);

    const id_company = company.rows[0].id_company;

    // select: id_job, id_applicant, applicant_name, job_role, accepted, applied_date
    const applications = await client.query(
      `
        SELECT
          job.id_job, job.role, job.work_type,
          applicant.id_user AS id_applicant, CONCAT(applicant.first_name, ' ', applicant.last_name) AS applicant_name,
          application.id_application, application.accepted, application.date_created AS applied_date
        FROM application
          JOIN job ON job.id_job = application.id_job
          JOIN "user" applicant ON applicant.id_user = application.id_user
          JOIN company ON job.id_company = company.id_company
        WHERE company.id_company = $1
        GROUP BY job.id_job, applicant.id_user, application.id_application;
      `,
      [id_company],
    );

    res.status(200).json(applications.rows);
  } catch (e) {
    handleError(res, e);
  }
});

router.post(
  "/application/accept/:id_application",
  authenticateToken,
  async (req, res) => {
    try {
      await client.query("BEGIN");

      // verify job ownership
      const verify = await client.query(
        `
          SELECT company.id_owner, job.id_job
          FROM application
          JOIN job ON job.id_job = application.id_job
          JOIN company ON company.id_company = job.id_company
          WHERE application.id_application = $1
          GROUP BY company.id_owner, job.id_job;
        `,
        [req.params.id_application],
      );
      if (verify.rows.length < 1) return res.sendStatus(404);

      const id_owner = verify.rows[0].id_owner;
      const id_job = verify.rows[0].id_job;
      if (id_owner !== req.id_user) return res.sendStatus(401);

      // sets application status
      await client.query(
        `UPDATE application SET accepted = TRUE WHERE id_application = $1;`,
        [req.params.id_application],
      );
      await client.query(
        `UPDATE job SET accepting_status = FALSE WHERE id_job = $1;`,
        [id_job],
      );

      await client.query("COMMIT");
      res.sendStatus(204);
    } catch (e) {
      await client.query("ROLLBACK");
      handleError(res, e);
    }
  },
);

router.get("/job", authenticateToken, async (req, res) => {
  try {
    // get company id
    const company = await client.query(
      `SELECT id_company FROM company WHERE id_owner = $1;`,
      [req.id_user],
    );
    if (company.rows.length < 1) return res.sendStatus(404);

    const id_company = company.rows[0].id_company;

    // select: role, salary, applicants count, date_created
    const jobs = await client.query(
      `
        SELECT job.id_job, job.role, job.salary, job.accepting_status, COUNT(application.id_application) AS aplicants, job.date_created
        FROM job
        JOIN company ON company.id_company = job.id_company
        LEFT JOIN application ON application.id_job = job.id_job
        WHERE company.id_company = $1
        GROUP BY job.id_job;
      `,
      [id_company],
    );

    res.status(200).json(jobs.rows);
  } catch (e) {
    handleError(res, e);
  }
});

// Other get
router.get("/:id_company", async (req, res) => {
  try {
    const company = await client.query(
      `
        SELECT company.*, CONCAT(u.first_name, ' ', u.last_name) AS owner_name, u.email, u.phone
        FROM company
        LEFT JOIN "user" u ON u.id_user = company.id_owner
        WHERE company.id_company = $1
        GROUP BY company.id_company, u.id_user;
      `,
      [req.params.id_company],
    );

    if (company.rows.length < 1) return res.sendStatus(404);
    res.status(200).json(company.rows[0]);
  } catch (e) {
    handleError(res, e);
  }
});

module.exports = router;
