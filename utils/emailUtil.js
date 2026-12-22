const nodemailer = require("nodemailer");

var readHTMLFile = function (path, callback) {
  fs.readFile(path, { encoding: "utf-8" }, function (err, html) {
    if (err) {
      callback(err);
    } else {
      let formattedHTML = html;

      // Change values in HTML template with actual variable values

      callback(null, formattedHTML);
    }
  });
};

const sendEmail = (recipients, header, html, values, callback) => {
  const transporter = nodemailer.createTransport({
    service: "gmail",
    auth: {
      user: process.env.GMAIL_SENDER,
      pass: process.env.GMAIL_KEY,
    },
  });

  // Creates HTML email content
  let data = [];
  Object.keys(values).forEach((k) => {
    data.push({ key: k, value: values[k] });
  });

  // TODO: Fix sent email not including content
  let insertedValues = html.split("$");
  insertedValues = insertedValues.map((v) => {
    const dataIndex = data.findIndex((d) => d.key === v);
    if (dataIndex !== -1) return data[dataIndex].value;
    else return v;
  });

  const joinedHTML = insertedValues.join("");

  // sends email
  var mailOptions = {
    from: process.env.EMAIL_SENDER,
    bcc: recipients,
    subject: header,
    html: joinedHTML,
  };

  transporter.sendMail(mailOptions, (error, info) => {
    if (error) callback(error);
    else callback(null, info);
  });
};

module.exports = sendEmail;
