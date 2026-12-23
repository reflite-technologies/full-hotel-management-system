const ExcelJS = require('exceljs');

const MAX_IMPORT_ROWS = 100;
const templates = Object.freeze({
    rooms: Object.freeze({
        fileName: 'hotel-rooms-template.xlsx',
        title: 'Room import template',
        columns: [
            { key: 'room_number', required: true, description: 'Unique room number for this hotel.', example: '101', width: 18, format: '@' },
            { key: 'floor', required: true, description: 'Ground Floor or an ordinal floor within the configured floor count.', example: '1st Floor', width: 20, format: '@' },
            { key: 'room_type', required: true, description: 'Room category.', example: 'Deluxe', width: 18, format: '@', options: ['Single', 'Double', 'Deluxe', 'Suite', 'Conference Hall'] },
            { key: 'bed_type', description: 'Bed configuration; leave blank for conference halls.', example: 'Queen Size', width: 20, format: '@', options: ['Single Bed', 'Double Bed', 'Queen Size', 'King Bed', 'Twin Beds'] },
            { key: 'capacity', required: true, description: 'Whole number from 1 to 100.', example: '2', width: 14, format: '0' },
            { key: 'price_per_night', required: true, description: 'Nightly rate in Kenyan shillings (KES).', example: '8500', width: 20, format: '0.00' },
            { key: 'status', required: true, description: 'Room status.', example: 'available', width: 18, format: '@', options: ['available', 'occupied', 'reserved', 'maintenance'] },
            { key: 'maintenance_info', description: 'Required when status is maintenance.', example: '', width: 34, format: '@' },
            { key: 'maintenance_priority', description: 'Maintenance priority, if applicable.', example: '', width: 22, format: '@', options: ['Low', 'Medium', 'High', 'Urgent'] },
            { key: 'features', description: 'Optional features separated by commas.', example: 'Balcony, Sea view', width: 32, format: '@' }
        ]
    }),
    reservations: Object.freeze({
        fileName: 'hotel-reservations-template.xlsx',
        title: 'Reservation import template',
        columns: [
            { key: 'guest_name', required: true, description: 'Name to show on the reservation.', example: 'Jamie Otieno', width: 24, format: '@' },
            { key: 'room_number', required: true, description: 'Existing room number in this hotel.', example: '101', width: 18, format: '@' },
            { key: 'check_in_date', required: true, description: 'Check-in date in YYYY-MM-DD format.', example: '2026-12-10', width: 20, format: 'yyyy-mm-dd' },
            { key: 'check_out_date', required: true, description: 'Check-out date in YYYY-MM-DD format; must be after check-in.', example: '2026-12-12', width: 22, format: 'yyyy-mm-dd' },
            { key: 'total_price', required: true, description: 'Total reservation price in Kenyan shillings (KES).', example: '17000', width: 18, format: '0.00' },
            { key: 'status', description: 'Defaults to pending when blank.', example: 'confirmed', width: 18, format: '@', options: ['pending', 'confirmed', 'checked in', 'checked out', 'cancelled'] },
            { key: 'payment_status', description: 'Defaults to Unpaid when blank.', example: 'Unpaid', width: 20, format: '@', options: ['Unpaid', 'Partially Paid', 'Paid'] },
            { key: 'amount_paid', description: 'Deposit amount. Must be positive when the hotel requires a deposit; otherwise defaults to 0.', example: '1000', width: 18, format: '0.00' },
            { key: 'notes', description: 'Optional reservation notes.', example: '', width: 36, format: '@' }
        ]
    }),
    users: Object.freeze({
        fileName: 'hotel-users-template.xlsx',
        title: 'User import template',
        columns: [
            { key: 'full_name', required: true, description: 'User display name.', example: 'Jamie Otieno', width: 26, format: '@' },
            { key: 'email', required: true, description: 'Unique login email address.', example: 'jamie@example.com', width: 32, format: '@' },
            { key: 'phone', description: 'Optional phone number.', example: '0712345678', width: 20, format: '@' },
            { key: 'role', description: 'Defaults to staff when blank.', example: 'staff', width: 18, format: '@', options: ['staff', 'receptionist', 'guest', 'accountant', 'manager'] },
            { key: 'password', required: true, description: 'Unique initial password; at least 8 characters. Passwords are hashed before storage.', example: '', width: 24, format: '@' }
        ],
        note: 'This worksheet contains initial passwords. Store and share it securely, then delete it after importing.'
    })
});

function getTemplateDefinition(resource) {
    return typeof resource === 'string' ? templates[resource] || null : null;
}

async function createImportTemplate(resource) {
    const definition = getTemplateDefinition(resource);
    if (!definition) throw new Error('Unsupported spreadsheet template.');

    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'REFLITE Hotel Management';
    workbook.subject = `${definition.title} for hotel administrators`;
    workbook.title = definition.title;
    workbook.created = new Date();

    const data = workbook.addWorksheet('Data');
    data.columns = definition.columns.map(({ key, width, format }) => ({
        header: key,
        key,
        width,
        style: { numFmt: format || '@' }
    }));
    data.views = [{ state: 'frozen', ySplit: 1 }];
    data.autoFilter = {
        from: { row: 1, column: 1 },
        to: { row: MAX_IMPORT_ROWS + 1, column: definition.columns.length }
    };
    const header = data.getRow(1);
    header.height = 28;
    header.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    header.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1874CD' } };
    header.alignment = { vertical: 'middle', wrapText: true };

    definition.columns.forEach((column, index) => {
        if (!column.options) return;
        for (let row = 2; row <= MAX_IMPORT_ROWS + 1; row += 1) {
            data.getCell(row, index + 1).dataValidation = {
                type: 'list',
                allowBlank: !column.required,
                formulae: [`"${column.options.join(',')}"`]
            };
        }
    });

    const instructions = workbook.addWorksheet('Instructions');
    instructions.columns = [
        { header: 'Column', key: 'column', width: 24 },
        { header: 'Required', key: 'required', width: 14 },
        { header: 'Description', key: 'description', width: 72 },
        { header: 'Example', key: 'example', width: 32 },
        { header: 'Allowed values', key: 'options', width: 48 }
    ];
    instructions.addRows(definition.columns.map((column) => ({
        column: column.key,
        required: column.required ? 'Yes' : 'No',
        description: column.description,
        example: column.example,
        options: column.options?.join(', ') || ''
    })));
    const instructionHeader = instructions.getRow(1);
    instructionHeader.height = 26;
    instructionHeader.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    instructionHeader.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1874CD' } };
    instructionHeader.alignment = { vertical: 'middle', wrapText: true };
    instructions.views = [{ state: 'frozen', ySplit: 1 }];
    instructions.getColumn('description').alignment = { wrapText: true, vertical: 'top' };
    instructions.getColumn('example').alignment = { wrapText: true, vertical: 'top' };
    instructions.getColumn('options').alignment = { wrapText: true, vertical: 'top' };

    instructions.addRow([]);
    const importRules = instructions.addRow({
        column: 'Import rules',
        description: `Fill in the Data worksheet, keep its first-row column names unchanged, and upload this .xlsx file. Imports are atomic: if any row is invalid, none are saved. Maximum ${MAX_IMPORT_ROWS} data rows.`
    });
    importRules.font = { bold: true, color: { argb: 'FF172A35' } };

    if (definition.note) {
        instructions.addRow([]);
        const note = instructions.addRow({ column: 'Security note', description: definition.note });
        note.font = { bold: true, color: { argb: 'FF9A3412' } };
    }

    return workbook.xlsx.writeBuffer();
}

function cellValue(value, header, rowNumber) {
    if (value === null || value === undefined) return '';
    if (value instanceof Date) return value.toISOString().slice(0, 10);
    if (typeof value === 'string' || typeof value === 'boolean') return String(value);
    if (typeof value === 'number') {
        if (header.endsWith('_date')) {
            const date = new Date(Date.UTC(1899, 11, 30) + Math.round(value * 86_400_000));
            if (Number.isNaN(date.getTime())) {
                throw new Error(`Row ${rowNumber}, column "${header}" contains an invalid date.`);
            }
            return date.toISOString().slice(0, 10);
        }
        return String(value);
    }
    throw new Error(`Row ${rowNumber}, column "${header}" must contain a plain value, not a formula or rich-text value.`);
}

async function parseImportWorkbook(buffer, resource) {
    const definition = getTemplateDefinition(resource);
    if (!definition) throw new Error('Unsupported spreadsheet import type.');

    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(buffer);
    if (workbook.worksheets.length > 2) {
        throw new Error('The workbook contains unexpected worksheets. Use the downloaded template.');
    }
    const worksheet = workbook.getWorksheet('Data');
    if (!worksheet) throw new Error('The workbook must contain a worksheet named "Data".');
    if (worksheet.rowCount > MAX_IMPORT_ROWS + 1) {
        throw new Error(`A worksheet may contain at most ${MAX_IMPORT_ROWS} data rows.`);
    }

    const headerRow = worksheet.getRow(1);
    const headers = [];
    for (let column = 1; column <= headerRow.cellCount; column += 1) {
        const value = headerRow.getCell(column).value;
        if (typeof value !== 'string' || !value.trim()) {
            throw new Error('The first row must contain the template column names without blank columns.');
        }
        headers.push(value.trim().toLowerCase());
    }
    const expectedHeaders = definition.columns.map(({ key }) => key);
    if (headers.length !== expectedHeaders.length ||
        new Set(headers).size !== headers.length ||
        expectedHeaders.some((header) => !headers.includes(header))) {
        throw new Error(`Column headers do not match the ${resource} template. Download a fresh template and keep its first row unchanged.`);
    }

    const rows = [];
    for (let rowNumber = 2; rowNumber <= worksheet.rowCount; rowNumber += 1) {
        const row = worksheet.getRow(rowNumber);
        const values = headers.map((header) => cellValue(
            row.getCell(headers.indexOf(header) + 1).value,
            header,
            rowNumber
        ));
        if (values.every((value) => typeof value === 'string' && !value.trim())) continue;
        rows.push({
            rowNumber,
            data: Object.fromEntries(headers.map((header, index) => [header, values[index]]))
        });
    }
    if (!rows.length) throw new Error('The Data worksheet does not contain any rows to import.');
    return rows;
}

module.exports = {
    MAX_IMPORT_ROWS,
    createImportTemplate,
    getTemplateDefinition,
    parseImportWorkbook
};
