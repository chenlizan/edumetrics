import {execFileSync} from 'node:child_process';

// Legacy workflows mutate shared demo identities and must use a disposable database.
const protectedDemo = execFileSync('docker', ['compose','exec','-T','api','python','-c',
  'from app.db import SessionLocal; from app.models import AuditLog; db=SessionLocal(); print(int(db.get(AuditLog,"demo-curation-20261029") is not None)); db.close()'
], {encoding:'utf8'}).trim();
if (protectedDemo === '1') {
  throw new Error('当前数据库是已整理的演示库，禁止运行会写入测试数据的旧验收套件。请使用独立测试数据库；演示库只读验收请运行 npm run test:demo。');
}
