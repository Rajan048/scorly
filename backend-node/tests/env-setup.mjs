import { randomBytes } from 'node:crypto';

// Values exist only in the test process; tests never connect to this URI.
process.env.NODE_ENV = 'test';
process.env.PORT = '8001';
process.env.MONGODB_URI = 'mongodb://127.0.0.1:27017/scorely_node_test';
process.env.MONGODB_DB_NAME = 'scorely_node_test';
process.env.JWT_SECRET = randomBytes(48).toString('base64url');
process.env.JWT_ISSUER = 'scorely-node-api-test';
process.env.JWT_AUDIENCE = 'scorely-client-test';
process.env.CORS_ORIGINS = 'http://localhost:3000,http://127.0.0.1:3000';
process.env.LOG_LEVEL = 'silent';
