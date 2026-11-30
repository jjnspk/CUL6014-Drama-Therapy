/**
 * 세션 데이터 삭제 (DATABASE_URL이 가리키는 DB).
 *   pnpm purge --session K7QM
 *   pnpm purge --older-than-days 7
 * 운영 컨테이너 안에서는: node dist/purge.js --session K7QM
 */
import "../apps/server/src/purge";
