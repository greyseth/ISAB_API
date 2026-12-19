const jwt = require("jsonwebtoken");

const authenticateTokenOptional = (req, res, next) => {
  if (req.path.includes("/login")) return next();

  const authHeader = req.headers["authorization"];
  const token = authHeader && authHeader.split(" ")[1];

  if (!token) return next();

  jwt.verify(token, process.env.TOKEN_SECRET, (err, tokenContents) => {
    if (err) return res.status(403).json({ error: err });
    req.id_user = tokenContents.id_user;
    next();
  });
};

module.exports = authenticateTokenOptional;
