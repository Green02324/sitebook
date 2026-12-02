import { useEffect, useState } from "react";
import { api } from "../api";
import { useAuth } from "../context/AuthContext";

// The signed-in user's company logo on a small white plate (white in dark mode
// too, so a dark logo stays readable). Shows nothing when no logo is saved.
export function CompanyLogo({ className = "" }: { className?: string }) {
  const { user } = useAuth();
  const [logo, setLogo] = useState<string | null>(null);

  useEffect(() => {
    if (!user?.hasLogo) {
      setLogo(null);
      return;
    }
    let live = true;
    api
      .get<{ logo: string | null }>("/users/me/logo")
      .then((r) => live && setLogo(r.logo))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [user?.hasLogo]);

  if (!logo) return null;
  return (
    <div style={{ background: "#ffffff" }} className={`inline-flex max-w-full items-center self-start rounded-lg border border-slate-200 px-3 py-2 ${className}`}>
      <img src={logo} alt={user?.companyName ? `${user.companyName} logo` : "Company logo"} className="max-h-14 max-w-[220px] object-contain" />
    </div>
  );
}
