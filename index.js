require("dotenv").config();

const express = require("express");
const cors = require("cors");
const path = require("path");

const app = express();
const port = 3001;

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(cors());

app.get("/", (req, res) => {
  res.send("ISAB API is running");
});

app.get("/img/:filename", (req, res) => {
  res.sendFile(req.params.filename, {
    root: path.join(__dirname + "/uploads"),
  });
});

const userRouter = require("./routes/auth");
const accountSetupRouter = require("./routes/accountsetup");
const companyRouter = require("./routes/company");
const jobRouter = require("./routes/job");
const applicationRouter = require("./routes/application");
const profileRouter = require("./routes/profile");
const sendEmail = require("./utils/emailUtil");
app.use("/user", userRouter);
app.use("/user/profile", profileRouter);
app.use("/user/setup", accountSetupRouter);
app.use("/company", companyRouter);
app.use("/job", jobRouter);
app.use("/application", applicationRouter);

app.listen(port, () => {
  console.log("ISAB API is running");
});
