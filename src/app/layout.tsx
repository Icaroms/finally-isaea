import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Gestao Previdenciaria | Acesso Interno",
  description:
    "Plataforma interna de gestao de clientes, casos e documentos previdenciarios.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="pt-BR">
      <body className="min-h-screen bg-slate-50 text-slate-900 antialiased">
        {children}
      </body>
    </html>
  );
}
