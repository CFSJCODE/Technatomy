/** Leitura centralizada do ambiente do servidor. Nunca importe este módulo em componentes cliente. */
function required(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Variável de ambiente ausente: ${name}`);
  return v;
}

export const serverEnv = {
  get databaseUrl() { return required("DATABASE_URL"); },
  /** KEK de 32 bytes (base64). Cifra as DEKs das credenciais; nunca sai do processo servidor. */
  get masterKey(): Buffer {
    const key = Buffer.from(required("TECHNATOMY_MASTER_KEY"), "base64");
    if (key.length !== 32) throw new Error("TECHNATOMY_MASTER_KEY deve ter 32 bytes em base64");
    return key;
  },
  get appOrigin() {
    if (process.env.APP_ORIGIN) return process.env.APP_ORIGIN;
    if (process.env.VERCEL_URL) return `https://${process.env.VERCEL_URL}`;
    return "http://localhost:3000";
  },
  get isProduction() { return process.env.NODE_ENV === "production"; },
};
