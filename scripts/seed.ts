/** Dados de referência (perfis, modelos, prompts, skills, flags) + demos curadas. Idempotente. */
import { loadEnv } from "./env";
loadEnv();
const { asSystem, withContext, closeDb } = await import("../src/server/db");
const { seedReferenceData, seedDemoProjects } = await import("../src/server/seed");

const admin = await asSystem(async (tx) => {
  const [a] = await tx<{ id: string }[]>`select id from users where role = 'super_admin' order by created_at limit 1`;
  await seedReferenceData(tx, a?.id ?? null);
  return a;
});
// as demos são criadas no contexto do próprio dono: a RLS de projects não deixa nem o "system" forjar owner_id
if (admin) await withContext({ userId: admin.id, role: "super_admin" }, (tx) => seedDemoProjects(tx, admin.id));
else console.log("Nenhum super_admin ainda: rode `npm run admin:create` e depois o seed de novo para publicar as demos.");
console.log("seed concluído");
await closeDb();
