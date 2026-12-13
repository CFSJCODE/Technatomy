import type { Metadata } from "next";
import { connection } from "next/server";
import "./globals.css";

export const metadata: Metadata = {
  title: "Technatomy — The Anatomy of Technology",
  description: "Explore. Disassemble. Understand.",
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Renderização dinâmica: o Next só aplica o nonce da CSP (gerado no proxy) a páginas dinâmicas.
  await connection();
  return (
    <html lang="pt-BR">
      <body className="antialiased">{children}</body>
    </html>
  );
}
