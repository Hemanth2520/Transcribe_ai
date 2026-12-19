import "@fontsource-variable/inter/index.css";
import "./style.css";
export const metadata = { title: "CallScribe | Recordings" };
export default function Layout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
