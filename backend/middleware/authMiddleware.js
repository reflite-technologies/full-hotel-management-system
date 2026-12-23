const jwt = require('jsonwebtoken');

const adminOrStaffRoles = new Set(['admin', 'hotel_admin', 'staff', 'receptionist', 'super_admin']);

const verifyToken = (req, res, next) => {
    const authorization = req.headers.authorization;
    const match = typeof authorization === 'string'
        ? authorization.match(/^Bearer\s+(\S+)$/i)
        : null;

    if (!match) {
        return res.status(401).json({ message: 'Authentication token required' });
    }

    if (!process.env.JWT_SECRET) {
        console.error('JWT_SECRET is not configured');
        return res.status(500).json({ message: 'Server authentication is not configured' });
    }

    try {
        const payload = jwt.verify(match[1], process.env.JWT_SECRET);
        if (
            typeof payload !== 'object' ||
            payload === null ||
            payload.userId === undefined ||
            payload.userId === null ||
            typeof payload.role !== 'string' ||
            !payload.role.trim()
        ) {
            return res.status(401).json({ message: 'Invalid authentication token' });
        }

        req.user = payload;
        return next();
    } catch (error) {
        if (
            error.name === 'JsonWebTokenError' ||
            error.name === 'TokenExpiredError' ||
            error.name === 'NotBeforeError'
        ) {
            return res.status(401).json({ message: 'Invalid or expired authentication token' });
        }

        console.error('Token verification failed:', error.message);
        return res.status(500).json({ message: 'Server error while verifying authentication token' });
    }
};

const verifyAdminOrStaff = (req, res, next) => verifyToken(req, res, () => {
    if (!adminOrStaffRoles.has(req.user.role)) {
        return res.status(403).json({ message: 'Admin or staff access required' });
    }

    return next();
});

const verifySuperAdmin = (req, res, next) => verifyToken(req, res, () => {
    if (req.user.role !== 'super_admin') {
        return res.status(403).json({ message: 'Super Admin access required' });
    }

    return next();
});

module.exports = { verifyToken, verifyAdminOrStaff, verifySuperAdmin };
