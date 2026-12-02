import { useEffect, useState, type FormEvent } from "react";
import { useAuth } from "../context/AuthContext";
import { api } from "../api";
import { BackLink } from "../components/BackLink";
import { centsToInputValue, toCents } from "../lib/money";
import type { User } from "../types";

// Shrinks a chosen picture to fit a 600 x 240 box and returns it as a small
// PNG (a JPEG only if the PNG is still large), ready to store.
async function shrinkLogo(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("That file isn't a picture this app can read. Try a PNG or JPEG."));
      el.src = url;
    });
    const scale = Math.min(1, 600 / img.naturalWidth, 240 / img.naturalHeight);
    const w = Math.max(1, Math.round(img.naturalWidth * scale));
    const h = Math.max(1, Math.round(img.naturalHeight * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(img, 0, 0, w, h);
    let data = canvas.toDataURL("image/png");
    if (data.length > 500_000) {
      // Photos and shaded artwork are far smaller as JPEG; paint white behind it first.
      ctx.globalCompositeOperation = "destination-over";
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, w, h);
      data = canvas.toDataURL("image/jpeg", 0.88);
    }
    return data;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function LogoCard() {
  const { user, updateUser } = useAuth();
  const [logo, setLogo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!user?.hasLogo) return;
    api
      .get<{ logo: string | null }>("/users/me/logo")
      .then((r) => setLogo(r.logo))
      .catch(() => {});
    // Only when the logo first shows up; saving below sets it directly.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function save(next: string | null) {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      updateUser(await api.put<User>("/users/me/logo", { logo: next }));
      setLogo(next);
      setMessage(next ? "Logo saved. It prints at the top of your documents." : "Logo removed.");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function choose(file: File | undefined) {
    if (!file) return;
    try {
      await save(await shrinkLogo(file));
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <div className="flex flex-col gap-3 rounded-lg border border-slate-200 bg-white p-4">
      <h2 className="font-semibold text-slate-900">Company logo</h2>
      <p className="text-xs text-slate-500">Printed at the top of your estimates, contracts, change orders and reports. A wide logo on a plain or see-through background looks best.</p>
      {/* White on purpose, in dark mode too: documents print on white paper. */}
      <div style={{ background: "#ffffff" }} className="flex min-h-24 items-center justify-center rounded-md border border-dashed border-slate-300 p-3">
        {logo ? <img src={logo} alt="Your company logo" className="max-h-20 max-w-full object-contain" /> : <span className="text-sm text-slate-400">No logo yet</span>}
      </div>
      {error && <div className="text-sm text-rose-600">{error}</div>}
      {message && <div className="text-sm text-emerald-600">{message}</div>}
      <div className="flex flex-wrap items-center gap-3">
        <label className={`cursor-pointer rounded-md bg-indigo-600 px-4 py-1.5 text-sm font-medium text-white ${busy ? "opacity-50" : ""}`}>
          {logo ? "Choose a different logo" : "Choose a logo"}
          <input
            type="file"
            accept="image/*"
            disabled={busy}
            className="sr-only"
            onChange={(e) => {
              void choose(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
        </label>
        {logo && (
          <button type="button" disabled={busy} onClick={() => save(null)} className="text-sm font-medium text-slate-600 disabled:opacity-50">
            Remove
          </button>
        )}
      </div>
    </div>
  );
}

export function Profile() {
  const { user, updateUser } = useAuth();
  const [name, setName] = useState(user?.name ?? "");
  const [email, setEmail] = useState(user?.email ?? "");
  const [avatarUrl, setAvatarUrl] = useState(user?.avatarUrl ?? "");
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileMessage, setProfileMessage] = useState<string | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);

  const [rate, setRate] = useState(user?.consultingRateCents != null ? centsToInputValue(user.consultingRateCents) : "");
  const [savingRate, setSavingRate] = useState(false);
  const [rateMessage, setRateMessage] = useState<string | null>(null);
  const [rateError, setRateError] = useState<string | null>(null);

  const [company, setCompany] = useState({
    companyName: user?.companyName ?? "",
    companyAddress: user?.companyAddress ?? "",
    companyPhone: user?.companyPhone ?? "",
    hicNumber: user?.hicNumber ?? "",
    cslNumber: user?.cslNumber ?? "",
  });
  const [companyMessage, setCompanyMessage] = useState<string | null>(null);
  const [companyError, setCompanyError] = useState<string | null>(null);

  // The wording that prints on client estimates and contracts. Until it's
  // edited, the standard text shows (and keeps improving with the app).
  const [defaults, setDefaults] = useState<{ estimate: string; contract: string } | null>(null);
  const [estimateText, setEstimateText] = useState(user?.estimateTerms ?? "");
  const [contractText, setContractText] = useState(user?.contractTerms ?? "");
  const [termsMessage, setTermsMessage] = useState<string | null>(null);
  const [termsError, setTermsError] = useState<string | null>(null);
  useEffect(() => {
    api
      .get<{ estimate: string; contract: string }>("/users/me/default-terms")
      .then((d) => {
        setDefaults(d);
        setEstimateText((t) => t || d.estimate);
        setContractText((t) => t || d.contract);
      })
      .catch(() => {});
  }, []);

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [savingPassword, setSavingPassword] = useState(false);
  const [passwordMessage, setPasswordMessage] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);

  async function handleProfileSubmit(e: FormEvent) {
    e.preventDefault();
    setProfileError(null);
    setProfileMessage(null);
    setSavingProfile(true);
    try {
      await api.put<User>("/users/me", { name, email, avatarUrl: avatarUrl || null });
      setProfileMessage("Profile updated.");
    } catch (err) {
      setProfileError((err as Error).message);
    } finally {
      setSavingProfile(false);
    }
  }

  async function handleRateSubmit(e: FormEvent) {
    e.preventDefault();
    setRateError(null);
    setRateMessage(null);
    let consultingRateCents: number | null = null;
    if (rate.trim() !== "") {
      try {
        consultingRateCents = toCents(rate);
        if (consultingRateCents <= 0) throw new Error("Rate must be greater than zero");
      } catch (err) {
        setRateError((err as Error).message);
        return;
      }
    }
    setSavingRate(true);
    try {
      await api.put<User>("/users/me", { consultingRateCents });
      setRateMessage(consultingRateCents === null ? "Default rate cleared." : "Default rate saved.");
    } catch (err) {
      setRateError((err as Error).message);
    } finally {
      setSavingRate(false);
    }
  }

  async function handleCompanySubmit(e: FormEvent) {
    e.preventDefault();
    setCompanyError(null);
    setCompanyMessage(null);
    try {
      updateUser(await api.put<User>("/users/me", company));
      setCompanyMessage("Company details saved.");
    } catch (err) {
      setCompanyError((err as Error).message);
    }
  }

  async function handleTermsSubmit(e: FormEvent) {
    e.preventDefault();
    if (!defaults) return;
    setTermsError(null);
    setTermsMessage(null);
    // Wording left as the standard text is stored as "standard", not as a copy.
    const same = (a: string, b: string) => a.trim() === b.trim();
    try {
      updateUser(
        await api.put<User>("/users/me", {
          estimateTerms: same(estimateText, defaults.estimate) ? null : estimateText,
          contractTerms: same(contractText, defaults.contract) ? null : contractText,
        }),
      );
      setTermsMessage("Wording saved.");
    } catch (err) {
      setTermsError((err as Error).message);
    }
  }

  async function handlePasswordSubmit(e: FormEvent) {
    e.preventDefault();
    setPasswordError(null);
    setPasswordMessage(null);
    setSavingPassword(true);
    try {
      await api.put("/users/me/password", { currentPassword, newPassword });
      setPasswordMessage("Password changed.");
      setCurrentPassword("");
      setNewPassword("");
    } catch (err) {
      setPasswordError((err as Error).message);
    } finally {
      setSavingPassword(false);
    }
  }

  const initials = (user?.name ?? "?")
    .split(" ")
    .map((p) => p[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  return (
    <div className="flex max-w-xl flex-col gap-8">
      <BackLink to="/dashboard" />

      <h1 className="text-2xl font-bold text-slate-900">Profile</h1>

      <div className="flex items-center gap-4">
        {avatarUrl ? (
          <img src={avatarUrl} alt="" className="h-16 w-16 rounded-full object-cover" />
        ) : (
          <div className="flex h-16 w-16 items-center justify-center rounded-full bg-indigo-600 text-lg font-bold text-white">{initials}</div>
        )}
        <div>
          <div className="font-semibold text-slate-900">{user?.name}</div>
          <div className="text-sm text-slate-500">Member since {user?.createdAt ? new Date(user.createdAt).toLocaleDateString() : ""}</div>
        </div>
      </div>

      <form className="flex flex-col gap-3 rounded-lg border border-slate-200 bg-white p-4" onSubmit={handleProfileSubmit}>
        <h2 className="font-semibold text-slate-900">Account details</h2>
        <label className="text-sm font-medium text-slate-700">
          Name
          <input value={name} onChange={(e) => setName(e.target.value)} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm" />
        </label>
        <label className="text-sm font-medium text-slate-700">
          Email
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm" />
        </label>
        <label className="text-sm font-medium text-slate-700">
          Avatar URL
          <input
            value={avatarUrl ?? ""}
            onChange={(e) => setAvatarUrl(e.target.value)}
            className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm"
            placeholder="https://…"
          />
        </label>
        {profileError && <div className="text-sm text-rose-600">{profileError}</div>}
        {profileMessage && <div className="text-sm text-emerald-600">{profileMessage}</div>}
        <button type="submit" disabled={savingProfile} className="self-start rounded-md bg-indigo-600 px-4 py-1.5 text-sm font-medium text-white disabled:opacity-50">
          {savingProfile ? "Saving…" : "Save changes"}
        </button>
      </form>

      <LogoCard />

      <form className="flex flex-col gap-3 rounded-lg border border-slate-200 bg-white p-4" onSubmit={handleCompanySubmit}>
        <h2 className="font-semibold text-slate-900">Your company</h2>
        <p className="text-xs text-slate-500">Printed at the top of client estimates, contracts and change orders.</p>
        {(
          [
            ["companyName", "Company name", "e.g. Greenberg Builders LLC"],
            ["companyAddress", "Business address (no P.O. box)", "Street, town, state, zip"],
            ["companyPhone", "Business phone", ""],
            ["hicNumber", "Home Improvement Contractor (HIC) registration number", "Required on a Massachusetts contract"],
            ["cslNumber", "Construction Supervisor License (CSL) number", "Optional"],
          ] as const
        ).map(([key, name, hint]) => (
          <label key={key} className="text-sm font-medium text-slate-700">
            {name}
            <input
              value={company[key]}
              onChange={(e) => setCompany((c) => ({ ...c, [key]: e.target.value }))}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm"
              placeholder={hint}
            />
          </label>
        ))}
        {companyError && <div className="text-sm text-rose-600">{companyError}</div>}
        {companyMessage && <div className="text-sm text-emerald-600">{companyMessage}</div>}
        <button type="submit" className="self-start rounded-md bg-indigo-600 px-4 py-1.5 text-sm font-medium text-white">
          Save company details
        </button>
      </form>

      <form className="flex flex-col gap-3 rounded-lg border border-slate-200 bg-white p-4" onSubmit={handleTermsSubmit}>
        <h2 className="font-semibold text-slate-900">Estimate and contract wording</h2>
        <p className="text-xs text-slate-500">
          Standard Massachusetts wording is filled in. Change it to fit how you work: each paragraph prints as a numbered item at the bottom. This is a starting point, not legal
          advice, so have an attorney read it.
        </p>
        {(
          [
            ["Disclaimers on the client estimate", estimateText, setEstimateText, defaults?.estimate],
            ["General terms in the client contract", contractText, setContractText, defaults?.contract],
          ] as const
        ).map(([name, text, setText, standard]) => (
          <label key={name} className="text-sm font-medium text-slate-700">
            {name}
            <textarea value={text} onChange={(e) => setText(e.target.value)} rows={12} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm" />
            {standard && text.trim() !== standard.trim() && (
              <button type="button" onClick={() => setText(standard)} className="mt-1 text-xs font-medium text-indigo-600">
                Reset to the standard wording
              </button>
            )}
          </label>
        ))}
        {termsError && <div className="text-sm text-rose-600">{termsError}</div>}
        {termsMessage && <div className="text-sm text-emerald-600">{termsMessage}</div>}
        <button type="submit" disabled={!defaults} className="self-start rounded-md bg-indigo-600 px-4 py-1.5 text-sm font-medium text-white disabled:opacity-50">
          Save wording
        </button>
      </form>

      <form className="flex flex-col gap-3 rounded-lg border border-slate-200 bg-white p-4" onSubmit={handleRateSubmit}>
        <h2 className="font-semibold text-slate-900">Hours Tracking</h2>
        <label className="text-sm font-medium text-slate-700">
          Default consulting rate (per hour)
          <input
            type="number"
            inputMode="decimal"
            step="0.01"
            min="0.01"
            value={rate}
            onChange={(e) => setRate(e.target.value)}
            className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm"
            placeholder="Optional"
          />
          <span className="mt-1 block text-xs font-normal text-slate-500">Used for any engagement that does not have its own rate. Leave blank to track hours without dollar amounts.</span>
        </label>
        {rateError && <div className="text-sm text-rose-600">{rateError}</div>}
        {rateMessage && <div className="text-sm text-emerald-600">{rateMessage}</div>}
        <button type="submit" disabled={savingRate} className="self-start rounded-md bg-indigo-600 px-4 py-1.5 text-sm font-medium text-white disabled:opacity-50">
          {savingRate ? "Saving…" : "Save rate"}
        </button>
      </form>

      <form className="flex flex-col gap-3 rounded-lg border border-slate-200 bg-white p-4" onSubmit={handlePasswordSubmit}>
        <h2 className="font-semibold text-slate-900">Change password</h2>
        <label className="text-sm font-medium text-slate-700">
          Current password
          <input
            type="password"
            required
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm"
          />
        </label>
        <label className="text-sm font-medium text-slate-700">
          New password
          <input
            type="password"
            required
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm"
          />
        </label>
        {passwordError && <div className="text-sm text-rose-600">{passwordError}</div>}
        {passwordMessage && <div className="text-sm text-emerald-600">{passwordMessage}</div>}
        <button type="submit" disabled={savingPassword} className="self-start rounded-md bg-indigo-600 px-4 py-1.5 text-sm font-medium text-white disabled:opacity-50">
          {savingPassword ? "Saving…" : "Change password"}
        </button>
      </form>
    </div>
  );
}
