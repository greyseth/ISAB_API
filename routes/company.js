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
