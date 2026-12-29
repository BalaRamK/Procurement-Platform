import type { Metadata } from "next";
import { SessionProvider } from "@/components/SessionProvider";
import { ThemeProvider } from "@/components/ThemeProvider";
import { EnvBanner } from "@/components/EnvBanner";
import { Toast } from "@/components/doa/Toast";
import { GlassLight } from "@/components/doa/GlassLight";
import "./globals.css";
import "./doa-theme.css";
import { doaEnabled } from "@/lib/doa/enabled";

export const metadata: Metadata = {
  title: "Procurement Platform",
  description: "Procurement ticketing platform with Azure AD SSO",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" data-ui={doaEnabled() ? "doa" : undefined} suppressHydrationWarning>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: doaEnabled() ? "document.documentElement.classList.remove('dark')" : `(function(){var t=localStorage.getItem('procurement-theme');if(t==='dark')document.documentElement.classList.add('dark');else document.documentElement.classList.remove('dark');})();`,
          }}
        />
      </head>
      <body suppressHydrationWarning>
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[100] focus:rounded-xl focus:bg-primary-600 focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-white focus:shadow-lg"
        >
          Skip to main content
        </a>
        <EnvBanner />
        <ThemeProvider>
          <SessionProvider>{children}</SessionProvider>
          {doaEnabled() && <Toast />}
          {doaEnabled() && <GlassLight />}
        </ThemeProvider>
      </body>
    </html>
  );
}
