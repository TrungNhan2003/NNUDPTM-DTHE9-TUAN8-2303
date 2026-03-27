const nodemailer = require("nodemailer");

const transporter = nodemailer.createTransport({
    host: "sandbox.smtp.mailtrap.io",
    port: 25,
    secure: false,
    auth: {
        user: "afb860a426d68e",
        pass: "d3964b7baf52ff",
    },
});

module.exports = {
    sendAccountMail: async function (to, username, password) {
        await transporter.sendMail({
            from: 'admin@heha.com',
            to: to,
            subject: "Thong tin tai khoan",
            text: `Tai khoan cua ban da duoc tao.
Username: ${username}
Password: ${password}`,
            html: `
                <h3>Tai khoan cua ban da duoc tao</h3>
                <p><b>Username:</b> ${username}</p>
                <p><b>Password:</b> ${password}</p>
            `
        });
    },

    sendMail: async function (to, url) {
        await transporter.sendMail({
            from: 'admin@heha.com',
            to: to,
            subject: "Reset Password email",
            text: "click vao day de reset password",
            html: "click vao <a href=\"" + url + "\">day</a> de reset password",
        });
    }
};