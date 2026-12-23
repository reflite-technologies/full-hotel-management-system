const express = require('express');
const multer = require('multer');
const {
    listRooms,
    createRoom,
    updateRoom,
    deleteRoom,
    listReservations,
    createReservation,
    updateReservation,
    deleteReservation,
    listInventory,
    createInventoryItem,
    updateInventoryItem,
    adjustInventory,
    deleteInventoryItem,
    listStaff,
    createStaff,
    listScheduleRequests,
    reviewScheduleRequest,
    updateStaff,
    deleteStaff,
    listPayments,
    listAccountantPayroll,
    createPayment,
    updatePayment,
    deletePayment,
    createRefund,
    updateRefund,
    deleteRefund,
    listUsers,
    createUser,
    updateUser,
    deleteUser,
    downloadSpreadsheetTemplate,
    importSpreadsheet,
    getSettings,
    saveSettings,
    getReports,
    listNotifications,
    markNotificationRead,
    updateHotelFloorCount
} = require('../controllers/administratorController');
const { verifyToken } = require('../middleware/authMiddleware');
const { requireActiveSubscription } = require('../middleware/subscriptionMiddleware');

const router = express.Router();
const spreadsheetUpload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 5 * 1024 * 1024, files: 1, fields: 0, parts: 1 },
    fileFilter(req, file, callback) {
        if (!file.originalname.toLowerCase().endsWith('.xlsx')) {
            return callback(new Error('Upload an .xlsx workbook.'));
        }
        return callback(null, true);
    }
}).single('file');

function handleSpreadsheetUpload(req, res, next) {
    spreadsheetUpload(req, res, (error) => {
        if (!error) return next();
        const status = error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
        return res.status(status).json({
            message: status === 413 ? 'The workbook must be 5 MB or smaller.' : error.message
        });
    });
}

const verifyHotelAdministrator = (req, res, next) => {
    if (!['admin', 'hotel_admin'].includes(req.user.role)) {
        return res.status(403).json({ message: 'Hotel administrator access required.' });
    }
    return next();
};

router.use(verifyToken, verifyHotelAdministrator, requireActiveSubscription);

router.get('/rooms', listRooms);
router.post('/rooms', createRoom);
router.put('/rooms/floors', updateHotelFloorCount);
router.put('/rooms/:id', updateRoom);
router.delete('/rooms/:id', deleteRoom);
router.get('/spreadsheets/:resource/template', downloadSpreadsheetTemplate);
router.post('/spreadsheets/:resource/import', handleSpreadsheetUpload, importSpreadsheet);

router.get('/reservations', listReservations);
router.post('/reservations', createReservation);
router.put('/reservations/:id', updateReservation);
router.delete('/reservations/:id', deleteReservation);

router.get('/inventory', listInventory);
router.post('/inventory', createInventoryItem);
router.put('/inventory/:itemId', updateInventoryItem);
router.patch('/inventory/:itemId/adjust', adjustInventory);
router.delete('/inventory/:itemId', deleteInventoryItem);

router.get('/staff', listStaff);
router.post('/staff', createStaff);
router.get('/schedule-requests', listScheduleRequests);
router.patch('/schedule-requests/:id/status', reviewScheduleRequest);
router.put('/staff/:staffId', updateStaff);
router.delete('/staff/:staffId', deleteStaff);

router.get('/payments', listPayments);
router.get('/payroll', listAccountantPayroll);
router.post('/payments', createPayment);
router.put('/payments/:id', updatePayment);
router.delete('/payments/:id', deletePayment);
router.post('/refunds', createRefund);
router.put('/refunds/:id', updateRefund);
router.delete('/refunds/:id', deleteRefund);

router.get('/users', listUsers);
router.post('/users', createUser);
router.put('/users/:id', updateUser);
router.delete('/users/:id', deleteUser);

router.get('/settings', getSettings);
router.put('/settings', saveSettings);
router.get('/reports', getReports);
router.get('/notifications', listNotifications);
router.patch('/notifications/:id/read', markNotificationRead);

module.exports = router;
