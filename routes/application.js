const express = require("express");
const authenticateToken = require("../middlewares/authenticateToken");
const handleError = require("../utils/handleError");
const client = require("../utils/db");
const router = express.Router();

router.get("/", authenticateToken, async (req, res) => {
  try {
    // select: job role, company name, salary, accepted, date_applied
    const applications = await client.query(
      `
        SELECT
          application.id_application, application.accepted, application.date_created AS date_applied,
          job.id_job, job.role, job.salary,
          company.id_company, company.name
        FROM application
          JOIN job ON job.id_job = application.id_job
          JOIN company ON company.id_company = job.id_company
        WHERE application.id_user = $1
        GROUP BY application.id_application, job.id_job, company.id_company;
      `,
      [req.id_user],
    );

    res.status(200).json(applications.rows);
  } catch (e) {
    handleError(res, e);
  }
});

module.exports = router;
