var express = require("express");
var router = express.Router();
let { uploadImage, uploadExcel } = require('../utils/uploadHandler');
let path = require('path');
let fs = require('fs');
let exceljs = require('exceljs');
let productModel = require('../schemas/products');
let InventoryModel = require('../schemas/inventories');
const { default: mongoose } = require('mongoose');
var slugify = require('slugify');

let userModel = require('../schemas/users');
let roleModel = require('../schemas/roles');
let cartModel = require('../schemas/carts');
let mailHandler = require('../utils/mailHandler');

function generateRandomPassword(length = 16) {
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
    let result = '';
    for (let i = 0; i < length; i++) {
        result += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    return result;
}

function getCellValue(cell) {
    if (!cell || cell.value === null || cell.value === undefined) return "";
    if (typeof cell.value === 'object' && cell.value.text) return cell.value.text.trim();
    return String(cell.value).trim();
}

router.post('/single', uploadImage.single('file'), function (req, res, next) {
    if (!req.file) {
        return res.status(404).send({
            message: "file not found"
        });
    }
    res.send({
        filename: req.file.filename,
        path: req.file.path,
        size: req.file.size
    });
});

router.post('/multiple', uploadImage.array('files', 5), function (req, res, next) {
    if (!req.files) {
        return res.status(404).send({
            message: "file not found"
        });
    }
    let filesInfor = req.files.map(e => {
        return {
            filename: e.filename,
            path: e.path,
            size: e.size
        };
    });
    res.send(filesInfor);
});

router.get('/:filename', function (req, res, next) {
    let pathFile = path.join(__dirname, '../uploads', req.params.filename);
    res.sendFile(pathFile);
});

router.post('/excel/v1', uploadExcel.single('file'), async function (req, res, next) {
    let filePath = path.join(__dirname, '../uploads', req.file.filename);
    let workBook = new exceljs.Workbook();
    await workBook.xlsx.readFile(filePath);
    let workSheet = workBook.worksheets[0];
    let errors = [];
    let products = await productModel.find({});
    let productTitles = products.map(e => e.title);
    let productSkus = products.map(e => e.sku);
    let result = [];

    for (let index = 2; index <= workSheet.rowCount; index++) {
        let rowError = [];
        let row = workSheet.getRow(index);
        let sku = row.getCell(1).value;
        let title = row.getCell(2).value;
        let category = row.getCell(3).value;
        let price = Number.parseInt(row.getCell(4).value);
        let stock = Number.parseInt(row.getCell(5).value);

        if (productSkus.includes(sku)) {
            rowError.push("sku bi trung " + sku);
        }
        if (productTitles.includes(title)) {
            rowError.push("title bi trung " + title);
        }
        if (price < 0 || isNaN(price)) {
            rowError.push("price khong hop le: " + row.getCell(4).value);
        }
        if (stock < 0 || isNaN(stock)) {
            rowError.push("stock khong hop le " + row.getCell(5).value);
        }

        if (rowError.length > 0) {
            errors.push(rowError);
            result.push(rowError);
        } else {
            let session = await mongoose.startSession();
            session.startTransaction();
            try {
                let newItem = new productModel({
                    sku: sku,
                    title: title,
                    slug: slugify(title, {
                        replacement: '-',
                        remove: undefined,
                        lower: false,
                        strict: false,
                        locale: 'vi'
                    }),
                    price: price,
                    description: title,
                    category: category
                });

                let newProduct = await newItem.save({ session });

                let newInventory = new InventoryModel({
                    product: newProduct._id,
                    stock: stock
                });

                newInventory = await newInventory.save({ session });
                await newInventory.populate('product');

                await session.commitTransaction();
                await session.endSession();

                productTitles.push(title);
                productSkus.push(sku);
                result.push(newInventory);
            } catch (errorCreate) {
                await session.abortTransaction();
                await session.endSession();
                errors.push(errorCreate.message);
                result.push(errorCreate.message);
            }
        }
    }

    res.send(result);
    fs.unlinkSync(filePath);
});

router.post('/excel/users', uploadExcel.single('file'), async function (req, res, next) {
    if (!req.file) {
        return res.status(400).send({ message: "file not found" });
    }

    let filePath = path.join(__dirname, '../uploads', req.file.filename);

    try {
        console.log("DB NAME:", mongoose.connection?.db?.databaseName);

        let workBook = new exceljs.Workbook();
        await workBook.xlsx.readFile(filePath);
        let workSheet = workBook.worksheets[0];

        if (!workSheet || workSheet.rowCount < 2) {
            return res.status(400).send({ message: "file excel khong co du lieu" });
        }

        let allRoles = await roleModel.find({}).lean();
        console.log("ALL ROLES:", allRoles);

        let defaultRole = await roleModel.findOne({
            name: { $regex: /^USER$/i },
            isDeleted: false
        });

        console.log("ROLE FOUND:", defaultRole);

        if (!defaultRole) {
            return res.status(400).send({
                message: 'Khong tim thay role "USER".',
                dbName: mongoose.connection?.db?.databaseName,
                roles: allRoles
            });
        }

        let result = [];

        for (let index = 2; index <= workSheet.rowCount; index++) {
            let row = workSheet.getRow(index);

            let username = getCellValue(row.getCell(1));
            let email = getCellValue(row.getCell(2)).toLowerCase();

            if (!username && !email) {
                continue;
            }

            let rowResult = {
                row: index,
                username,
                email
            };

            let rowErrors = [];

            if (!username) {
                rowErrors.push("username khong duoc rong");
            }

            if (!email) {
                rowErrors.push("email khong duoc rong");
            } else {
                let emailRegex = /^\S+@\S+\.\S+$/;
                if (!emailRegex.test(email)) {
                    rowErrors.push("email khong dung dinh dang");
                }
            }

            let existedUsername = await userModel.findOne({
                username: username,
                isDeleted: false
            });

            if (existedUsername) {
                rowErrors.push(`username da ton tai: ${username}`);
            }

            let existedEmail = await userModel.findOne({
                email: email,
                isDeleted: false
            });

            if (existedEmail) {
                rowErrors.push(`email da ton tai: ${email}`);
            }

            if (rowErrors.length > 0) {
                rowResult.status = "failed";
                rowResult.errors = rowErrors;
                result.push(rowResult);
                continue;
            }

            let plainPassword = generateRandomPassword(16);
            let session = await mongoose.startSession();

            try {
                session.startTransaction();

                let newUser = new userModel({
                    username: username,
                    password: plainPassword,
                    email: email,
                    role: defaultRole._id,
                    fullName: "",
                    avatarUrl: "",
                    status: false
                });

                newUser = await newUser.save({ session });

                let newCart = new cartModel({
                    user: newUser._id
                });

                await newCart.save({ session });

                await session.commitTransaction();

                try {
                    await mailHandler.sendAccountMail(email, username, plainPassword);
                    rowResult.status = "success";
                    rowResult.message = "Tao user thanh cong va da gui email";
                } catch (mailError) {
                    rowResult.status = "partial_success";
                    rowResult.message = "Tao user thanh cong nhung gui email that bai";
                    rowResult.mailError = mailError.message;
                }

                result.push(rowResult);
            } catch (errorCreate) {
                await session.abortTransaction();
                rowResult.status = "failed";
                rowResult.errors = [errorCreate.message];
                result.push(rowResult);
            } finally {
                await session.endSession();
            }
        }

        return res.send(result);
    } catch (error) {
        return res.status(500).send({ message: error.message });
    } finally {
        if (fs.existsSync(filePath)) {
            fs.unlinkSync(filePath);
        }
    }
});

module.exports = router;