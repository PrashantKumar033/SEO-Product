import { createDatabase, seed } from './index.js';
const db = createDatabase();
try { await seed(db); console.log('Products and plans seeded. No customer or sample analytics created.'); }
finally { await db.$disconnect(); }
