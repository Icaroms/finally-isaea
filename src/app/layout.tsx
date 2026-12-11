import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "GestorPrev | Gestao Previdenciaria",
  description:
    "Plataforma interna de gestao previdenciaria, atendimento e conformidade LGPD.",
};

const THEME_INIT_SCRIPT = `(function(){try{var t=localStorage.getItem('gestorprev_theme');if(t==='dark'){document.documentElement.classList.add('dark');}else{document.documentElement.classList.remove('dark');}}catch(e){}})();`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="pt-BR" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="min-h-screen antialiased">
        {children}
      </body>
    </html>
  );
}
