const migrations = [
    require('./migrateHotelSchema'),
    require('./migrateHotelRegistrationSchema'),
    require('./migrateAdministratorSchema'),
    require('./migrateGuestSchema'),
    require('./migrateStaffSchema'),
    require('./migrateAccountantSchema'),
    require('./migrateManagerSchema'),
    require('./migrateNotificationsSchema'),
    require('./migrateSubscriptionSchema')
];

async function runMigrations() {
    for (const migrate of migrations) {
        await migrate();
    }
}

module.exports = runMigrations;
