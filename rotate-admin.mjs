import {rotateAdmin,closePool} from './lib/db.mjs';
try{await rotateAdmin();console.log('Sandi admin diperbarui. Semua sesi administrator lama dihapus.');}
finally{await closePool();}
