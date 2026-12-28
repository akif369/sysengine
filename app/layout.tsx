import "@fontsource-variable/inter";
import "./styles/style.css";
export const metadata = { title: "SysEngine · Hospital CRM" };
// Apply the device theme before first paint, including on the sign-in screen.
const themeScript = `(() => {
  let theme;
  try { theme = localStorage.getItem("sysengine.theme"); } catch {}
  document.documentElement.dataset.theme = theme === "light" || theme === "dark"
    ? theme : matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
})();`;
export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en-IN" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
