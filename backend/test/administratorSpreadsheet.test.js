const assert = require('node:assert/strict');
const test = require('node:test');
const ExcelJS = require('exceljs');
const {
    createImportTemplate,
    getTemplateDefinition,
    parseImportWorkbook
} = require('../services/administratorSpreadsheet');

test('generates Data and Instructions worksheets for each administrator import type', async () => {
    for (const resource of ['rooms', 'reservations', 'users']) {
        const workbook = new ExcelJS.Workbook();
        await workbook.xlsx.load(await createImportTemplate(resource));
        const data = workbook.getWorksheet('Data');
        const headers = data.getRow(1).values.slice(1);

        assert.deepEqual(headers, getTemplateDefinition(resource).columns.map(({ key }) => key));
        assert.ok(workbook.getWorksheet('Instructions'));
        assert.equal(data.rowCount, 101);
        assert.equal(data.getRow(2).getCell(1).value, null);
    }
    assert.ok(getTemplateDefinition('rooms').columns
        .find(({ key }) => key === 'room_type').options.includes('Conference Hall'));
    assert.equal(getTemplateDefinition('rooms').columns
        .find(({ key }) => key === 'bed_type').required, undefined);
});

test('parses a matching worksheet and returns its original row number', async () => {
    const workbook = new ExcelJS.Workbook();
    const worksheet = workbook.addWorksheet('Data');
    const headers = getTemplateDefinition('rooms').columns.map(({ key }) => key);
    worksheet.addRow(headers);
    worksheet.addRow([
        '101', 'Ground Floor', 'Double', 'Queen Size', 2, 8500, 'available', '', '', 'Balcony, Sea view'
    ]);

    const rows = await parseImportWorkbook(await workbook.xlsx.writeBuffer(), 'rooms');

    assert.deepEqual(rows, [{
        rowNumber: 2,
        data: {
            room_number: '101',
            floor: 'Ground Floor',
            room_type: 'Double',
            bed_type: 'Queen Size',
            capacity: '2',
            price_per_night: '8500',
            status: 'available',
            maintenance_info: '',
            maintenance_priority: '',
            features: 'Balcony, Sea view'
        }
    }]);
});

test('preserves worksheet dates in YYYY-MM-DD format', async () => {
    const workbook = new ExcelJS.Workbook();
    const worksheet = workbook.addWorksheet('Data');
    const headers = getTemplateDefinition('reservations').columns.map(({ key }) => key);
    worksheet.addRow(headers);
    worksheet.addRow([
        'Jamie Otieno',
        '101',
        new Date(Date.UTC(2026, 11, 10)),
        new Date(Date.UTC(2026, 11, 12)),
        17000,
        'confirmed',
        'Unpaid',
        0,
        ''
    ]);
    worksheet.getCell(2, 3).numFmt = 'yyyy-mm-dd';
    worksheet.getCell(2, 4).numFmt = 'yyyy-mm-dd';

    const [row] = await parseImportWorkbook(await workbook.xlsx.writeBuffer(), 'reservations');

    assert.equal(row.data.check_in_date, '2026-12-10');
    assert.equal(row.data.check_out_date, '2026-12-12');
});

test('rejects mismatched headers and formula cells', async () => {
    const wrongHeaders = new ExcelJS.Workbook();
    wrongHeaders.addWorksheet('Data').addRow(['room_number', 'price_per_night']);
    await assert.rejects(
        parseImportWorkbook(await wrongHeaders.xlsx.writeBuffer(), 'rooms'),
        /Column headers do not match/
    );

    const formulas = new ExcelJS.Workbook();
    const worksheet = formulas.addWorksheet('Data');
    const headers = getTemplateDefinition('rooms').columns.map(({ key }) => key);
    worksheet.addRow(headers);
    const row = worksheet.addRow(headers.map(() => ''));
    row.getCell(1).value = { formula: '1+1', result: 2 };
    await assert.rejects(
        parseImportWorkbook(await formulas.xlsx.writeBuffer(), 'rooms'),
        /formula or rich-text value/
    );
});
