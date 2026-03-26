"use client";

import {
  type CSSProperties,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

type Tx = {
  id: string;
  status: string;
  transferId?: string | null;
  qrImagePath?: string | null;
  totalToPayMga?: string | number | null;
  destinationAmountCny?: string | number | null;
  failureReason?: string | null;
  createdAt: string;
  customer?: {
    messengerPsid?: string | null;
    fullName?: string | null;
    phone?: string | null;
  } | null;
};

type ApiListResponse = {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  items: Tx[];
};

type AuditLogItem = {
  at: string;
  actor: string;
  action:
    | "RESOLVE_SUCCESS"
    | "RESOLVE_FAILED"
    | "UPDATE_EXCHANGE_RATE"
    | "UPDATE_BOT_REPLY";
  transactionId: string;
  payload: Record<string, unknown>;
  result: Record<string, unknown>;
};

type AuditLogResponse = {
  totalReturned: number;
  items: AuditLogItem[];
};

type AdminUser = {
  id: string;
  email: string;
  name: string;
  role: "OWNER" | "ADMIN" | "REVIEWER";
  createdAt: string;
};

type ResolveBody = {
  transferIdVerified: boolean;
  amountVerified: boolean;
  payoutSent: boolean;
  result: "SUCCESS" | "FAILED";
  failureReason?: string;
};

type SidebarSection =
  | "Dashboard"
  | "Transactions"
  | "Customers"
  | "Audit Logs"
  | "Reports"
  | "Settings";
type ReplyLang = "EN" | "FR" | "MG";
type BotReplyKey =
  | "greeting"
  | "ask_amount"
  | "invalid_amount"
  | "confirm_help"
  | "ask_qr"
  | "expired"
  | "waiting_qr_text_only"
  | "invalid_qr"
  | "transfer_number"
  | "ask_transfer_id"
  | "invalid_transfer_id"
  | "transfer_id_received"
  | "waiting_transfer_id_text_only"
  | "handoff_notice"
  | "unexpected_image"
  | "final_success"
  | "final_failed";

const API_BASE = process.env.NEXT_PUBLIC_BOT_API_URL || "http://localhost:3000";
const ADMIN_API_TOKEN = process.env.NEXT_PUBLIC_ADMIN_API_TOKEN || "";
const ADMIN_USER = process.env.NEXT_PUBLIC_ADMIN_USER || "local-admin";
const ADMIN_ROLE = process.env.NEXT_PUBLIC_ADMIN_ROLE || "REVIEWER";

const RESOLVABLE_STATUSES = new Set([
  "READY_FOR_HANDOFF",
  "AWAITING_TRANSFER_ID",
  "AWAITING_HUMAN",
  "IN_PROGRESS",
]);

const BOT_REPLY_TEMPLATE_OPTIONS: Array<{ key: BotReplyKey; label: string }> = [
  { key: "greeting", label: "Greeting" },
  { key: "ask_amount", label: "Ask Amount" },
  { key: "invalid_amount", label: "Invalid Amount" },
  { key: "confirm_help", label: "Confirm Help" },
  { key: "ask_qr", label: "Ask QR" },
  { key: "expired", label: "Expired" },
  { key: "waiting_qr_text_only", label: "Waiting QR (Text Only)" },
  { key: "invalid_qr", label: "Invalid QR" },
  { key: "transfer_number", label: "Transfer Number" },
  { key: "ask_transfer_id", label: "Ask Transfer ID" },
  { key: "invalid_transfer_id", label: "Invalid Transfer ID" },
  { key: "transfer_id_received", label: "Transfer ID Received" },
  {
    key: "waiting_transfer_id_text_only",
    label: "Waiting Transfer ID (Text Only)",
  },
  { key: "handoff_notice", label: "Handoff Notice" },
  { key: "unexpected_image", label: "Unexpected Image" },
  { key: "final_success", label: "Final Success" },
  { key: "final_failed", label: "Final Failed" },
];

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return "Unknown error";
}

async function getResponseErrorMessage(
  res: Response,
  fallback: string,
): Promise<string> {
  const txt = await res.text();
  if (res.status === 403) {
    return `403 Forbidden: You do not have permission for this action. ${txt}`;
  }

  return `${fallback} (${res.status}): ${txt}`;
}

function getStatusPillStyle(status: string): CSSProperties {
  const base: CSSProperties = {
    borderRadius: 999,
    padding: "4px 10px",
    fontSize: 12,
    fontWeight: 700,
    display: "inline-block",
  };

  if (status === "SUCCESS")
    return { ...base, background: "#dcfce7", color: "#166534" };
  if (status === "FAILED")
    return { ...base, background: "#fee2e2", color: "#991b1b" };
  if (status === "INFO")
    return { ...base, background: "#e0e7ff", color: "#3730a3" };
  if (RESOLVABLE_STATUSES.has(status)) {
    return { ...base, background: "#dbeafe", color: "#1d4ed8" };
  }

  return { ...base, background: "#e5e7eb", color: "#334155" };
}

function cardStyle(): CSSProperties {
  return {
    background: "rgba(255,255,255,0.7)",
    backdropFilter: "blur(10px)",
    border: "1px solid rgba(255,255,255,0.7)",
    borderRadius: 18,
    boxShadow: "0 18px 40px rgba(15, 23, 42, 0.08)",
  };
}

function metricCard(
  title: string,
  value: string | number,
  hint: string,
  accent: string,
) {
  return (
    <div
      style={{
        ...cardStyle(),
        padding: 16,
        minHeight: 110,
        position: "relative",
        overflow: "hidden",
      }}
    >
      <div
        style={{
          position: "absolute",
          width: 95,
          height: 95,
          top: -24,
          right: -20,
          borderRadius: "50%",
          background: accent,
          filter: "blur(18px)",
          opacity: 0.34,
        }}
      />
      <div style={{ fontSize: 12, color: "#64748b" }}>{title}</div>
      <div
        style={{
          marginTop: 12,
          display: "flex",
          alignItems: "baseline",
          gap: 8,
        }}
      >
        <strong style={{ fontSize: 32, lineHeight: 1 }}>{value}</strong>
        <span style={{ color: "#0891b2", fontWeight: 600, fontSize: 12 }}>
          {hint}
        </span>
      </div>
    </div>
  );
}

export default function HomePage() {
  const [isCompact, setIsCompact] = useState(false);
  const [isTablet, setIsTablet] = useState(false);
  const [isMobile, setIsMobile] = useState(false);
  const [status, setStatus] = useState("");
  const [loading, setLoading] = useState(false);
  const [items, setItems] = useState<Tx[]>([]);
  const [logs, setLogs] = useState<AuditLogItem[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [actionLoadingId, setActionLoadingId] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [activeSection, setActiveSection] =
    useState<SidebarSection>("Dashboard");
  const [visibleRows, setVisibleRows] = useState(25);
  const [currentPage, setCurrentPage] = useState(1);
  const [exchangeRateInput, setExchangeRateInput] = useState("");
  const [cnyToMgaInput, setCnyToMgaInput] = useState("");
  const [savingRate, setSavingRate] = useState(false);
  const [rateMessage, setRateMessage] = useState<string | null>(null);
  const [botReplyKey, setBotReplyKey] = useState<BotReplyKey>("handoff_notice");
  const [botReplyTemplates, setBotReplyTemplates] = useState<
    Record<ReplyLang, string>
  >({
    EN: "",
    FR: "",
    MG: "",
  });
  const [savingBotReply, setSavingBotReply] = useState(false);
  const [botReplyMessage, setBotReplyMessage] = useState<string | null>(null);
  const [adminUsers, setAdminUsers] = useState<AdminUser[]>([]);
  const [newAdminName, setNewAdminName] = useState("");
  const [newAdminEmail, setNewAdminEmail] = useState("");
  const [newAdminPassword, setNewAdminPassword] = useState("");
  const [newAdminRole, setNewAdminRole] = useState<"ADMIN" | "REVIEWER">(
    "REVIEWER",
  );
  const [savingAdminUser, setSavingAdminUser] = useState(false);
  const [adminUserMessage, setAdminUserMessage] = useState<string | null>(null);

  const dashboardRef = useRef<HTMLElement | null>(null);
  const transactionsRef = useRef<HTMLElement | null>(null);
  const customersRef = useRef<HTMLElement | null>(null);
  const auditLogsRef = useRef<HTMLElement | null>(null);
  const reportsRef = useRef<HTMLElement | null>(null);
  const settingsRef = useRef<HTMLElement | null>(null);

  const query = useMemo(() => {
    const p = new URLSearchParams();
    if (status) p.set("status", status);
    p.set("page", "1");
    p.set("limit", "200");
    return p.toString();
  }, [status]);

  const authHeaders = useMemo(
    () =>
      ADMIN_API_TOKEN
        ? {
            Authorization: `Bearer ${ADMIN_API_TOKEN}`,
            "x-admin-user": ADMIN_USER,
            "x-admin-role": ADMIN_ROLE,
          }
        : undefined,
    [],
  );

  const loadTransactions = useCallback(async () => {
    const res = await fetch(`${API_BASE}/admin/transactions?${query}`, {
      cache: "no-store",
      headers: authHeaders,
    });

    if (!res.ok) {
      throw new Error(
        await getResponseErrorMessage(res, "Failed to load transactions"),
      );
    }

    const data: ApiListResponse = await res.json();
    setItems(data.items || []);
  }, [query]);

  const loadAuditLogs = useCallback(async () => {
    const res = await fetch(`${API_BASE}/admin/audit-logs?limit=20`, {
      cache: "no-store",
      headers: authHeaders,
    });

    if (!res.ok) {
      throw new Error(
        await getResponseErrorMessage(res, "Failed to load audit logs"),
      );
    }

    const data: AuditLogResponse = await res.json();
    setLogs(data.items || []);
  }, []);

  const loadExchangeRate = useCallback(async () => {
    const res = await fetch(`${API_BASE}/admin/exchange-rate`, {
      cache: "no-store",
      headers: authHeaders,
    });

    if (!res.ok) {
      throw new Error(
        await getResponseErrorMessage(res, "Failed to load exchange rate"),
      );
    }

    const data: { rate: string | number } = await res.json();
    const mgaToCny = Number(data.rate ?? 0);
    setExchangeRateInput(String(mgaToCny));
    if (mgaToCny > 0) {
      setCnyToMgaInput((1 / mgaToCny).toFixed(2));
    } else {
      setCnyToMgaInput("");
    }
  }, []);

  const loadBotReplyTemplates = useCallback(async () => {
    const res = await fetch(`${API_BASE}/admin/bot-replies/${botReplyKey}`, {
      cache: "no-store",
      headers: authHeaders,
    });

    if (!res.ok) {
      throw new Error(
        await getResponseErrorMessage(res, "Failed to load bot replies"),
      );
    }

    const data: { templates?: Partial<Record<ReplyLang, string>> } =
      await res.json();
    setBotReplyTemplates({
      EN: data.templates?.EN || "",
      FR: data.templates?.FR || "",
      MG: data.templates?.MG || "",
    });
  }, [botReplyKey]);

  const loadAdminUsers = useCallback(async () => {
    const res = await fetch(`${API_BASE}/admin/users`, {
      cache: "no-store",
      headers: authHeaders,
    });

    if (!res.ok) {
      throw new Error(
        await getResponseErrorMessage(res, "Failed to load admin users"),
      );
    }

    const data: AdminUser[] = await res.json();
    setAdminUsers(data || []);
  }, [authHeaders]);

  const loadAdminUsers = useCallback(async () => {
    const res = await fetch(`${API_BASE}/admin/users`, {
      cache: "no-store",
      headers: authHeaders,
    });

    if (!res.ok) {
      throw new Error(
        await getResponseErrorMessage(res, "Failed to load admin users"),
      );
    }

    const data: AdminUser[] = await res.json();
    setAdminUsers(data || []);
  }, [authHeaders]);

  const loadAdminUsersData = useCallback(async () => {
    const res = await fetch(`${API_BASE}/admin/users`, {
      cache: "no-store",
      headers: authHeaders,
    });

    if (!res.ok) {
      throw new Error(
        await getResponseErrorMessage(res, "Failed to load admin users"),
      );
    }

    const data: AdminUser[] = await res.json();
    setAdminUsers(data || []);
  }, [authHeaders]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      await Promise.all([
        loadTransactions(),
        loadAuditLogs(),
        loadExchangeRate(),
        loadBotReplyTemplates(),
        loadAdminUsersData(),
      ]);
    } catch (e: unknown) {
      setError(getErrorMessage(e));
    } finally {
      setLoading(false);
    }
  }, [
    loadAuditLogs,
    loadBotReplyTemplates,
    loadExchangeRate,
    loadTransactions,
    loadAdminUsersData,
  ]);

  useEffect(() => {
    const syncLayout = () => {
      const width = window.innerWidth;
      setIsCompact(width < 1200);
      setIsTablet(width < 1024);
      setIsMobile(width < 768);
    };
    syncLayout();
    window.addEventListener("resize", syncLayout);
    return () => window.removeEventListener("resize", syncLayout);
  }, []);

  useEffect(() => {
    const markSession = async () => {
      if (!authHeaders) return;
      try {
        await fetch(`${API_BASE}/admin/auth/login`, {
          method: "POST",
          headers: authHeaders,
          cache: "no-store",
        });
      } catch {
        // ignore session marker failures
      }
    };

    void markSession();

    return () => {
      if (!authHeaders) return;
      void fetch(`${API_BASE}/admin/auth/logout`, {
        method: "POST",
        headers: authHeaders,
        keepalive: true,
      });
    };
  }, [authHeaders]);

  useEffect(() => {
    load();
  }, [load]);

  async function resolveTx(tx: Tx, result: "SUCCESS" | "FAILED") {
    if (!RESOLVABLE_STATUSES.has(tx.status)) return;

    const ok = window.confirm(`Mark transaction ${tx.id} as ${result}?`);
    if (!ok) return;

    setActionLoadingId(tx.id);
    setError(null);

    try {
      const body: ResolveBody = {
        transferIdVerified: result === "SUCCESS",
        amountVerified: result === "SUCCESS",
        payoutSent: result === "SUCCESS",
        result,
      };

      if (result === "FAILED") {
        const reason = window.prompt(
          "Failure reason (required for reject):",
          "Manual review failed",
        );

        if (!reason || !reason.trim()) {
          throw new Error("Failure reason is required for rejection.");
        }

        body.failureReason = reason.trim();
        body.transferIdVerified = false;
        body.amountVerified = false;
        body.payoutSent = false;
      }

      const res = await fetch(
        `${API_BASE}/admin/transactions/${tx.id}/resolve`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(authHeaders || {}),
          },
          body: JSON.stringify(body),
        },
      );

      if (!res.ok) {
        throw new Error(await getResponseErrorMessage(res, "Resolve failed"));
      }

      await load();
    } catch (e: unknown) {
      setError(getErrorMessage(e));
    } finally {
      setActionLoadingId(null);
    }
  }

  function escapeHtml(value: string | number | null | undefined): string {
    return String(value ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#39;");
  }

  function downloadTransactionsReport(range: "weekly" | "monthly" | "yearly") {
    const now = new Date();
    const rangeStart = new Date(now);

    if (range === "weekly") rangeStart.setDate(now.getDate() - 7);
    if (range === "monthly") rangeStart.setMonth(now.getMonth() - 1);
    if (range === "yearly") rangeStart.setFullYear(now.getFullYear() - 1);

    const selected = items.filter((tx) => new Date(tx.createdAt) >= rangeStart);
    const tableRows = selected
      .map(
        (tx, index) => `<tr>
          <td>${index + 1}</td>
          <td>${escapeHtml(tx.id)}</td>
          <td>${escapeHtml(tx.status)}</td>
          <td>${escapeHtml(tx.transferId ?? "-")}</td>
          <td>${escapeHtml(tx.totalToPayMga ?? "-")}</td>
          <td>${escapeHtml(tx.destinationAmountCny ?? "-")}</td>
          <td>${escapeHtml(tx.customer?.fullName ?? "-")}</td>
          <td>${escapeHtml(tx.customer?.phone ?? "-")}</td>
          <td>${escapeHtml(tx.customer?.messengerPsid ?? "-")}</td>
          <td>${escapeHtml(tx.failureReason ?? "-")}</td>
          <td>${escapeHtml(new Date(tx.createdAt).toLocaleString())}</td>
        </tr>`,
      )
      .join("");

    const htmlReport = `<!DOCTYPE html>
<html>
  <head>
    <meta charset="UTF-8" />
    <style>
      body { font-family: Arial, sans-serif; padding: 16px; }
      h1 { color: #1d4ed8; margin-bottom: 0; }
      .meta { margin-top: 6px; margin-bottom: 16px; color: #334155; font-size: 12px; }
      table { border-collapse: collapse; width: 100%; }
      th, td { border: 1px solid #cbd5e1; padding: 8px; font-size: 12px; }
      th { background: #e2e8f0; font-weight: 700; }
      tr:nth-child(even) { background: #f8fafc; }
    </style>
  </head>
  <body>
    <h1>MadaPay Transactions Report (${escapeHtml(range.toUpperCase())})</h1>
    <div class="meta">
      Generated: ${escapeHtml(now.toLocaleString())} <br />
      Period start: ${escapeHtml(rangeStart.toLocaleString())} <br />
      Total rows: ${selected.length}
    </div>
    <table>
      <thead>
        <tr>
          <th>#</th>
          <th>Transaction ID</th>
          <th>Status</th>
          <th>Transfer ID</th>
          <th>Total MGA</th>
          <th>Destination CNY</th>
          <th>Customer Name</th>
          <th>Phone</th>
          <th>Messenger PSID</th>
          <th>Failure Reason</th>
          <th>Created</th>
        </tr>
      </thead>
      <tbody>
        ${tableRows || '<tr><td colspan="11">No transactions for selected range.</td></tr>'}
      </tbody>
    </table>
  </body>
</html>`;

    const blob = new Blob([htmlReport], {
      type: "application/vnd.ms-excel;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `madapay-transactions-${range}-${now.toISOString().slice(0, 10)}.xls`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  function handleSidebarClick(section: SidebarSection) {
    setActiveSection(section);

    const sectionRefMap: Record<
      SidebarSection,
      { current: HTMLElement | null }
    > = {
      Dashboard: dashboardRef,
      Transactions: transactionsRef,
      Customers: customersRef,
      "Audit Logs": auditLogsRef,
      Reports: reportsRef,
      Settings: settingsRef,
    };

    sectionRefMap[section].current?.scrollIntoView({
      behavior: "smooth",
      block: "start",
    });
  }

  async function updateExchangeRate() {
    const cnyToMga = Number(cnyToMgaInput);
    if (!Number.isFinite(cnyToMga) || cnyToMga <= 0) {
      setRateMessage("1 CNY to MGA must be a positive number.");
      return;
    }
    const next = 1 / cnyToMga;

    setSavingRate(true);
    setRateMessage(null);
    setError(null);

    try {
      const res = await fetch(`${API_BASE}/admin/exchange-rate`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(authHeaders || {}),
        },
        body: JSON.stringify({ rate: next }),
      });

      if (!res.ok) {
        throw new Error(
          await getResponseErrorMessage(res, "Failed to update exchange rate"),
        );
      }

      setRateMessage("Exchange rate updated successfully.");
      await load();
    } catch (e: unknown) {
      const message = getErrorMessage(e);
      setRateMessage(message);
      setError(message);
    } finally {
      setSavingRate(false);
    }
  }

  async function updateBotReplyTemplate() {
    if (
      !botReplyTemplates.EN.trim() ||
      !botReplyTemplates.FR.trim() ||
      !botReplyTemplates.MG.trim()
    ) {
      setBotReplyMessage("All language templates are required.");
      return;
    }

    setSavingBotReply(true);
    setBotReplyMessage(null);
    setError(null);

    try {
      const res = await fetch(`${API_BASE}/admin/bot-replies/${botReplyKey}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(authHeaders || {}),
        },
        body: JSON.stringify(botReplyTemplates),
      });

      if (!res.ok) {
        throw new Error(
          await getResponseErrorMessage(res, "Failed to update bot reply"),
        );
      }

      setBotReplyMessage("Bot reply template updated successfully.");
      await loadBotReplyTemplates();
    } catch (e: unknown) {
      const message = getErrorMessage(e);
      setBotReplyMessage(message);
      setError(message);
    } finally {
      setSavingBotReply(false);
    }
  }

  async function createAdminUser() {
    if (
      !newAdminName.trim() ||
      !newAdminEmail.trim() ||
      !newAdminPassword.trim()
    ) {
      setAdminUserMessage("Name, email and password are required.");
      return;
    }

    setSavingAdminUser(true);
    setAdminUserMessage(null);

    try {
      const res = await fetch(`${API_BASE}/admin/users`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(authHeaders || {}),
        },
        body: JSON.stringify({
          name: newAdminName.trim(),
          email: newAdminEmail.trim().toLowerCase(),
          password: newAdminPassword,
          role: newAdminRole,
        }),
      });

      if (!res.ok) {
        throw new Error(
          await getResponseErrorMessage(res, "Failed to create admin user"),
        );
      }

      setAdminUserMessage("Admin user created successfully.");
      setNewAdminName("");
      setNewAdminEmail("");
      setNewAdminPassword("");
      await loadAdminUsersData();
    } catch (e: unknown) {
      const message = getErrorMessage(e);
      setAdminUserMessage(message);
      setError(message);
    } finally {
      setSavingAdminUser(false);
    }
  }

  async function updateAdminUserRole(
    id: string,
    role: "OWNER" | "ADMIN" | "REVIEWER",
  ) {
    try {
      const res = await fetch(`${API_BASE}/admin/users/${id}/role`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          ...(authHeaders || {}),
        },
        body: JSON.stringify({ role }),
      });

      if (!res.ok) {
        throw new Error(
          await getResponseErrorMessage(res, "Failed to update admin role"),
        );
      }

      setAdminUserMessage("Admin role updated successfully.");
      await loadAdminUsersData();
    } catch (e: unknown) {
      const message = getErrorMessage(e);
      setAdminUserMessage(message);
      setError(message);
    }
  }

  const pendingCount = items.filter((tx) =>
    RESOLVABLE_STATUSES.has(tx.status),
  ).length;
  const successCount = items.filter((tx) => tx.status === "SUCCESS").length;
  const failedCount = items.filter((tx) => tx.status === "FAILED").length;

  const totalPages = Math.max(1, Math.ceil(items.length / visibleRows));
  const safePage = Math.min(currentPage, totalPages);
  const startIndex = (safePage - 1) * visibleRows;
  const endIndex = startIndex + visibleRows;
  const visibleTransactions = items.slice(startIndex, endIndex);
  const uniqueCustomers = useMemo(() => {
    const customerMap = new Map<string, Tx["customer"]>();

    items.forEach((tx) => {
      const key =
        tx.customer?.messengerPsid ||
        tx.customer?.phone ||
        tx.customer?.fullName;
      if (!key || !tx.customer) return;
      if (!customerMap.has(key)) customerMap.set(key, tx.customer);
    });

    return [...customerMap.values()];
  }, [items]);

  return (
    <main
      style={{
        minHeight: "100vh",
        background:
          "radial-gradient(circle at 10% 10%, #dbeafe 0%, #c7d2fe 30%, #d8b4fe 58%, #e2e8f0 100%)",
        padding: isCompact ? "10px 6px" : "20px 14px",
        fontFamily: "Inter, Arial, sans-serif",
        color: "#0f172a",
      }}
    >
      <div
        style={{
          ...cardStyle(),
          width: "100%",
          margin: 0,
          padding: isCompact ? 8 : 14,
          border: "1px solid rgba(148, 163, 184, 0.26)",
        }}
      >
        <div
          style={{
            display: "grid",
            gridTemplateColumns: isTablet ? "1fr" : "240px minmax(0,1fr)",
            gap: isCompact ? 10 : 14,
          }}
        >
          <aside
            style={{
              ...cardStyle(),
              padding: 14,
              minHeight: isTablet ? "auto" : 860,
            }}
          >
            <div
              style={{
                fontWeight: 800,
                fontSize: 24,
                marginBottom: 18,
                color: "#1d4ed8",
              }}
            >
              MadaPay
            </div>
            <div
              style={{
                display: "flex",
                flexDirection: isTablet ? "row" : "column",
                gap: 6,
                overflowX: isTablet ? "auto" : "visible",
                paddingBottom: isTablet ? 4 : 0,
              }}
            >
              {[
                "Dashboard",
                "Transactions",
                "Customers",
                "Audit Logs",
                "Reports",
                "Settings",
              ].map((item) => (
                <button
                  key={item}
                  onClick={() => handleSidebarClick(item as SidebarSection)}
                  style={{
                    border: 0,
                    width: isTablet ? "auto" : "100%",
                    flexShrink: 0,
                    textAlign: "left",
                    padding: "10px 12px",
                    borderRadius: 10,
                    marginBottom: isTablet ? 0 : 6,
                    background:
                      activeSection === item
                        ? "linear-gradient(135deg, #dbeafe 0%, #e9d5ff 100%)"
                        : "transparent",
                    color: activeSection === item ? "#1e3a8a" : "#334155",
                    fontWeight: activeSection === item ? 700 : 500,
                    cursor: "pointer",
                  }}
                >
                  {item}
                </button>
              ))}
            </div>
          </aside>

          <section style={{ display: "grid", gap: 14 }}>
            <header
              ref={dashboardRef}
              style={{
                ...cardStyle(),
                padding: 14,
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: 10,
                flexWrap: "wrap",
              }}
            >
              <div>
                <div style={{ fontSize: isMobile ? 22 : 28, fontWeight: 800 }}>
                  Hello, {ADMIN_USER} ({ADMIN_ROLE})
                </div>
                <div style={{ color: "#64748b", fontSize: 13 }}>
                  Review transactions, resolve statuses and monitor audit logs
                </div>
              </div>
              <div
                style={{
                  display: "flex",
                  gap: 8,
                  alignItems: "center",
                  flexWrap: "wrap",
                }}
              >
                <input
                  readOnly
                  value={status || "ALL"}
                  style={{
                    border: "1px solid #cbd5e1",
                    borderRadius: 999,
                    padding: "8px 14px",
                    fontSize: 12,
                    width: 130,
                    background: "#f8fafc",
                  }}
                />
                <button
                  onClick={load}
                  disabled={loading}
                  style={{
                    border: 0,
                    borderRadius: 999,
                    background: "#2563eb",
                    color: "#fff",
                    fontWeight: 700,
                    padding: "8px 14px",
                    cursor: "pointer",
                  }}
                >
                  {loading ? "Refreshing..." : "Refresh"}
                </button>
              </div>
            </header>

            <section
              style={{
                display: "grid",
                gap: 10,
                gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))",
              }}
            >
              {metricCard("Total Loaded", items.length, "+ live", "#a5b4fc")}
              {metricCard("Needs Action", pendingCount, "queue", "#93c5fd")}
              {metricCard("Success", successCount, "approved", "#86efac")}
              {metricCard("Failed", failedCount, "rejected", "#fca5a5")}
            </section>

            <section
              ref={transactionsRef}
              style={{ ...cardStyle(), padding: 14 }}
            >
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  flexWrap: "wrap",
                  gap: 10,
                }}
              >
                <h2 style={{ margin: 0 }}>Transaction Summary</h2>
                <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                  <label style={{ fontSize: 12, color: "#64748b" }}>
                    Filter:
                  </label>
                  <select
                    value={status}
                    onChange={(e) => {
                      setStatus(e.target.value);
                      setCurrentPage(1);
                    }}
                    style={{
                      border: "1px solid #cbd5e1",
                      borderRadius: 8,
                      padding: "6px 10px",
                    }}
                  >
                    <option value="">ALL</option>
                    <option value="AWAITING_TRANSFER_ID">
                      AWAITING_TRANSFER_ID
                    </option>
                    <option value="READY_FOR_HANDOFF">READY_FOR_HANDOFF</option>
                    <option value="AWAITING_HUMAN">AWAITING_HUMAN</option>
                    <option value="IN_PROGRESS">IN_PROGRESS</option>
                    <option value="SUCCESS">SUCCESS</option>
                    <option value="FAILED">FAILED</option>
                  </select>
                  <label
                    style={{ fontSize: 12, color: "#64748b", marginLeft: 8 }}
                  >
                    Rows:
                  </label>
                  <select
                    value={visibleRows}
                    onChange={(e) => {
                      setVisibleRows(Number(e.target.value));
                      setCurrentPage(1);
                    }}
                    style={{
                      border: "1px solid #cbd5e1",
                      borderRadius: 8,
                      padding: "6px 10px",
                    }}
                  >
                    <option value={25}>25</option>
                    <option value={50}>50</option>
                    <option value={100}>100</option>
                    <option value={200}>200</option>
                  </select>
                </div>
              </div>
              <div style={{ marginTop: 8, fontSize: 12, color: "#64748b" }}>
                Showing {items.length === 0 ? 0 : startIndex + 1}-
                {Math.min(endIndex, items.length)} of {items.length}{" "}
                transactions
              </div>

              {error && (
                <div
                  style={{
                    marginTop: 10,
                    padding: "10px 12px",
                    background: "#fee2e2",
                    color: "#991b1b",
                    borderRadius: 8,
                  }}
                >
                  {error}
                </div>
              )}

              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: isCompact
                    ? "minmax(0,1fr)"
                    : "minmax(0,1fr) minmax(280px, 32%)",
                  gap: 12,
                  marginTop: 12,
                }}
              >
                <div style={{ overflowX: "auto" }}>
                  {!isMobile && (
                    <table
                      width="100%"
                      cellPadding={10}
                      style={{
                        borderCollapse: "collapse",
                        minWidth: isTablet ? 760 : 900,
                      }}
                    >
                      <thead>
                        <tr
                          style={{
                            textAlign: "left",
                            borderBottom: "1px solid #dbe1ea",
                          }}
                        >
                          <th>ID</th>
                          <th>Status</th>
                          <th>Transfer ID</th>
                          <th>Total MGA</th>
                          <th>Dest CNY</th>
                          <th>Created</th>
                          <th>QR</th>
                          <th>Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {visibleTransactions.map((tx) => {
                          const canResolve = RESOLVABLE_STATUSES.has(tx.status);
                          const busy = actionLoadingId === tx.id;

                          return (
                            <tr
                              key={tx.id}
                              style={{ borderBottom: "1px solid #edf2f7" }}
                            >
                              <td
                                style={{
                                  fontSize: 12,
                                  color: "#334155",
                                  wordBreak: "break-all",
                                }}
                              >
                                {tx.id}
                              </td>
                              <td>
                                <span style={getStatusPillStyle(tx.status)}>
                                  {tx.status}
                                </span>
                              </td>
                              <td
                                style={{
                                  maxWidth: 180,
                                  wordBreak: "break-word",
                                  overflowWrap: "anywhere",
                                  fontFamily:
                                    "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
                                  fontSize: 13,
                                }}
                                title={tx.transferId || "-"}
                              >
                                {tx.transferId || "-"}
                              </td>
                              <td>{String(tx.totalToPayMga ?? "-")}</td>
                              <td>{String(tx.destinationAmountCny ?? "-")}</td>
                              <td>{new Date(tx.createdAt).toLocaleString()}</td>
                              <td>
                                {tx.qrImagePath ? (
                                  <button
                                    onClick={() =>
                                      setPreviewUrl(tx.qrImagePath!)
                                    }
                                    style={{
                                      border: "1px solid #cbd5e1",
                                      borderRadius: 8,
                                      padding: "6px 10px",
                                    }}
                                  >
                                    View
                                  </button>
                                ) : (
                                  "-"
                                )}
                              </td>
                              <td
                                style={{
                                  display: "flex",
                                  gap: 8,
                                  flexWrap: "wrap",
                                }}
                              >
                                <button
                                  onClick={() => resolveTx(tx, "SUCCESS")}
                                  disabled={!canResolve || busy}
                                  style={{
                                    border: 0,
                                    borderRadius: 8,
                                    padding: "6px 10px",
                                    background: "#16a34a",
                                    color: "#fff",
                                    cursor:
                                      canResolve && !busy
                                        ? "pointer"
                                        : "not-allowed",
                                    opacity: canResolve && !busy ? 1 : 0.5,
                                  }}
                                >
                                  {busy ? "Working..." : "Approve"}
                                </button>
                                <button
                                  onClick={() => resolveTx(tx, "FAILED")}
                                  disabled={!canResolve || busy}
                                  style={{
                                    border: 0,
                                    borderRadius: 8,
                                    padding: "6px 10px",
                                    background: "#dc2626",
                                    color: "#fff",
                                    cursor:
                                      canResolve && !busy
                                        ? "pointer"
                                        : "not-allowed",
                                    opacity: canResolve && !busy ? 1 : 0.5,
                                  }}
                                >
                                  {busy ? "Working..." : "Reject"}
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                        {visibleTransactions.length === 0 && !loading && (
                          <tr>
                            <td
                              colSpan={8}
                              style={{
                                textAlign: "center",
                                padding: 20,
                                color: "#64748b",
                              }}
                            >
                              No transactions found.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  )}
                  {isMobile && (
                    <div style={{ display: "grid", gap: 10 }}>
                      {visibleTransactions.map((tx) => {
                        const canResolve = RESOLVABLE_STATUSES.has(tx.status);
                        const busy = actionLoadingId === tx.id;
                        return (
                          <div
                            key={tx.id}
                            style={{
                              border: "1px solid #e2e8f0",
                              borderRadius: 12,
                              padding: 10,
                              background: "#ffffffd1",
                            }}
                          >
                            <div
                              style={{
                                fontSize: 11,
                                color: "#475569",
                                wordBreak: "break-all",
                              }}
                            >
                              {tx.id}
                            </div>
                            <div style={{ marginTop: 6 }}>
                              <span style={getStatusPillStyle(tx.status)}>
                                {tx.status}
                              </span>
                            </div>
                            <div style={{ marginTop: 8, fontSize: 13 }}>
                              <strong>Transfer ID:</strong>{" "}
                              <span
                                style={{
                                  wordBreak: "break-word",
                                  overflowWrap: "anywhere",
                                  fontFamily: "ui-monospace, monospace",
                                }}
                              >
                                {tx.transferId || "-"}
                              </span>
                            </div>
                            <div style={{ marginTop: 6, fontSize: 13 }}>
                              MGA: {String(tx.totalToPayMga ?? "-")} · CNY:{" "}
                              {String(tx.destinationAmountCny ?? "-")}
                            </div>
                            <div
                              style={{
                                marginTop: 6,
                                fontSize: 12,
                                color: "#64748b",
                              }}
                            >
                              {new Date(tx.createdAt).toLocaleString()}
                            </div>
                            <div
                              style={{
                                marginTop: 10,
                                display: "flex",
                                gap: 8,
                                flexWrap: "wrap",
                              }}
                            >
                              {tx.qrImagePath && (
                                <button
                                  onClick={() => setPreviewUrl(tx.qrImagePath!)}
                                  style={{
                                    border: "1px solid #cbd5e1",
                                    borderRadius: 8,
                                    padding: "6px 10px",
                                  }}
                                >
                                  View QR
                                </button>
                              )}
                              <button
                                onClick={() => resolveTx(tx, "SUCCESS")}
                                disabled={!canResolve || busy}
                                style={{
                                  border: 0,
                                  borderRadius: 8,
                                  padding: "6px 10px",
                                  background: "#16a34a",
                                  color: "#fff",
                                  opacity: canResolve && !busy ? 1 : 0.5,
                                }}
                              >
                                {busy ? "Working..." : "Approve"}
                              </button>
                              <button
                                onClick={() => resolveTx(tx, "FAILED")}
                                disabled={!canResolve || busy}
                                style={{
                                  border: 0,
                                  borderRadius: 8,
                                  padding: "6px 10px",
                                  background: "#dc2626",
                                  color: "#fff",
                                  opacity: canResolve && !busy ? 1 : 0.5,
                                }}
                              >
                                {busy ? "Working..." : "Reject"}
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div style={{ ...cardStyle(), padding: 12 }}>
                  <h3 style={{ margin: "4px 0 12px" }}>Recent Audit</h3>
                  <div
                    style={{
                      maxHeight: 345,
                      overflowY: "auto",
                      display: "grid",
                      gap: 8,
                    }}
                  >
                    {logs.slice(0, 8).map((log, idx) => (
                      <div
                        key={`${log.transactionId}-${idx}`}
                        style={{
                          border: "1px solid #e2e8f0",
                          borderRadius: 12,
                          padding: 10,
                          background: "#ffffffcc",
                        }}
                      >
                        <div
                          style={{
                            display: "flex",
                            justifyContent: "space-between",
                            gap: 8,
                          }}
                        >
                          <span
                            style={getStatusPillStyle(
                              log.action === "RESOLVE_SUCCESS"
                                ? "SUCCESS"
                                : log.action === "UPDATE_EXCHANGE_RATE" ||
                                    log.action === "UPDATE_BOT_REPLY"
                                  ? "INFO"
                                  : "FAILED",
                            )}
                          >
                            {log.action}
                          </span>
                          <span style={{ fontSize: 11, color: "#64748b" }}>
                            {new Date(log.at).toLocaleTimeString()}
                          </span>
                        </div>
                        <div style={{ marginTop: 8, fontSize: 12 }}>
                          <div style={{ fontWeight: 700 }}>{log.actor}</div>
                          <div style={{ color: "#64748b" }}>
                            {log.transactionId}
                          </div>
                        </div>
                      </div>
                    ))}
                    {logs.length === 0 && (
                      <div style={{ color: "#64748b", fontSize: 13 }}>
                        No audit logs yet.
                      </div>
                    )}
                  </div>
                </div>
              </div>
              <div
                style={{
                  marginTop: 12,
                  display: "flex",
                  justifyContent: "flex-end",
                  gap: 8,
                }}
              >
                <button
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  disabled={safePage === 1}
                  style={{
                    border: "1px solid #cbd5e1",
                    borderRadius: 8,
                    padding: "6px 10px",
                    cursor: safePage === 1 ? "not-allowed" : "pointer",
                  }}
                >
                  Previous
                </button>
                <span
                  style={{
                    alignSelf: "center",
                    fontSize: 12,
                    color: "#475569",
                  }}
                >
                  Page {safePage} / {totalPages}
                </span>
                <button
                  onClick={() =>
                    setCurrentPage((p) => Math.min(totalPages, p + 1))
                  }
                  disabled={safePage === totalPages}
                  style={{
                    border: "1px solid #cbd5e1",
                    borderRadius: 8,
                    padding: "6px 10px",
                    cursor: safePage === totalPages ? "not-allowed" : "pointer",
                  }}
                >
                  Next
                </button>
              </div>
            </section>

            <section ref={customersRef} style={{ ...cardStyle(), padding: 14 }}>
              <h2 style={{ margin: "0 0 10px" }}>Customers</h2>
              <div style={{ overflowX: "auto" }}>
                <table
                  width="100%"
                  cellPadding={10}
                  style={{ borderCollapse: "collapse", minWidth: 680 }}
                >
                  <thead>
                    <tr
                      style={{
                        textAlign: "left",
                        borderBottom: "1px solid #e2e8f0",
                        color: "#334155",
                      }}
                    >
                      <th>Name</th>
                      <th>Phone</th>
                      <th>Messenger PSID</th>
                    </tr>
                  </thead>
                  <tbody>
                    {uniqueCustomers.map((customer, idx) => (
                      <tr
                        key={`${customer?.messengerPsid || customer?.phone || customer?.fullName}-${idx}`}
                        style={{ borderBottom: "1px solid #f1f5f9" }}
                      >
                        <td>{customer?.fullName || "-"}</td>
                        <td>{customer?.phone || "-"}</td>
                        <td>{customer?.messengerPsid || "-"}</td>
                      </tr>
                    ))}
                    {uniqueCustomers.length === 0 && (
                      <tr>
                        <td
                          colSpan={3}
                          style={{
                            textAlign: "center",
                            padding: 20,
                            color: "#64748b",
                          }}
                        >
                          No customer records loaded.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>

            <section ref={auditLogsRef} style={{ ...cardStyle(), padding: 14 }}>
              <h2 style={{ margin: "0 0 10px" }}>All Audit Logs</h2>
              <div style={{ overflowX: "auto" }}>
                <table
                  width="100%"
                  cellPadding={10}
                  style={{ borderCollapse: "collapse", minWidth: 680 }}
                >
                  <thead>
                    <tr
                      style={{
                        textAlign: "left",
                        borderBottom: "1px solid #e2e8f0",
                        color: "#334155",
                      }}
                    >
                      <th>Time</th>
                      <th>Actor</th>
                      <th>Action</th>
                      <th>Transaction ID</th>
                    </tr>
                  </thead>
                  <tbody>
                    {logs.map((log, idx) => (
                      <tr
                        key={`${log.transactionId}-${idx}`}
                        style={{ borderBottom: "1px solid #f1f5f9" }}
                      >
                        <td>{new Date(log.at).toLocaleString()}</td>
                        <td>{log.actor}</td>
                        <td>
                          <span
                            style={getStatusPillStyle(
                              log.action === "RESOLVE_SUCCESS"
                                ? "SUCCESS"
                                : log.action === "UPDATE_EXCHANGE_RATE" ||
                                    log.action === "UPDATE_BOT_REPLY"
                                  ? "INFO"
                                  : "FAILED",
                            )}
                          >
                            {log.action}
                          </span>
                        </td>
                        <td>{log.transactionId}</td>
                      </tr>
                    ))}
                    {logs.length === 0 && (
                      <tr>
                        <td
                          colSpan={4}
                          style={{
                            textAlign: "center",
                            padding: 20,
                            color: "#64748b",
                          }}
                        >
                          No audit logs yet.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>

            <section ref={reportsRef} style={{ ...cardStyle(), padding: 14 }}>
              <h2 style={{ margin: "0 0 10px" }}>Reports</h2>
              <p style={{ margin: "0 0 12px", color: "#64748b", fontSize: 13 }}>
                Export transaction reports for Excel. Download starts
                immediately.
              </p>
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                <button
                  onClick={() => downloadTransactionsReport("weekly")}
                  style={{
                    border: 0,
                    borderRadius: 8,
                    padding: "8px 12px",
                    background: "#0ea5e9",
                    color: "#fff",
                    fontWeight: 700,
                    cursor: "pointer",
                  }}
                >
                  Export Weekly
                </button>
                <button
                  onClick={() => downloadTransactionsReport("monthly")}
                  style={{
                    border: 0,
                    borderRadius: 8,
                    padding: "8px 12px",
                    background: "#2563eb",
                    color: "#fff",
                    fontWeight: 700,
                    cursor: "pointer",
                  }}
                >
                  Export Monthly
                </button>
                <button
                  onClick={() => downloadTransactionsReport("yearly")}
                  style={{
                    border: 0,
                    borderRadius: 8,
                    padding: "8px 12px",
                    background: "#1d4ed8",
                    color: "#fff",
                    fontWeight: 700,
                    cursor: "pointer",
                  }}
                >
                  Export Yearly
                </button>
              </div>
            </section>

            <section ref={settingsRef} style={{ ...cardStyle(), padding: 14 }}>
              <h2 style={{ margin: "0 0 8px" }}>Settings</h2>
              <p style={{ margin: 0, color: "#64748b", fontSize: 13 }}>
                Connected API base: <strong>{API_BASE}</strong>
              </p>
              <div
                style={{
                  marginTop: 14,
                  display: "grid",
                  gap: 8,
                  maxWidth: 420,
                }}
              >
                <label
                  style={{ fontSize: 12, color: "#334155", fontWeight: 600 }}
                >
                  Exchange Rate (1 CNY → MGA)
                </label>
                <div style={{ display: "flex", gap: 8 }}>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={cnyToMgaInput}
                    onChange={(e) => setCnyToMgaInput(e.target.value)}
                    style={{
                      flex: 1,
                      border: "1px solid #cbd5e1",
                      borderRadius: 8,
                      padding: "8px 10px",
                      fontSize: 14,
                    }}
                  />
                  <button
                    onClick={updateExchangeRate}
                    disabled={savingRate}
                    style={{
                      border: 0,
                      borderRadius: 8,
                      padding: "8px 12px",
                      background: "#2563eb",
                      color: "#fff",
                      fontWeight: 700,
                      cursor: savingRate ? "not-allowed" : "pointer",
                      opacity: savingRate ? 0.7 : 1,
                    }}
                  >
                    {savingRate ? "Saving..." : "Update Rate"}
                  </button>
                </div>
                {rateMessage && (
                  <div
                    style={{
                      fontSize: 12,
                      color: "#334155",
                      background: "#e2e8f0",
                      padding: "8px 10px",
                      borderRadius: 8,
                    }}
                  >
                    {rateMessage}
                  </div>
                )}
                <div style={{ fontSize: 12, color: "#64748b" }}>
                  Stored internally as MGA → CNY:{" "}
                  <strong>{exchangeRateInput || "-"}</strong>
                </div>
              </div>

              <div
                style={{
                  marginTop: 18,
                  display: "grid",
                  gap: 8,
                  maxWidth: 760,
                }}
              >
                <h3 style={{ margin: "0 0 2px" }}>Bot Reply Template</h3>
                <p style={{ margin: 0, color: "#64748b", fontSize: 12 }}>
                  Customize any bot template message. Select a template key,
                  then edit EN/FR/MG texts.
                </p>
                <label style={{ display: "grid", gap: 4, maxWidth: 360 }}>
                  <span
                    style={{ fontSize: 12, color: "#334155", fontWeight: 700 }}
                  >
                    Template Key
                  </span>
                  <select
                    value={botReplyKey}
                    onChange={(e) => {
                      setBotReplyKey(e.target.value as BotReplyKey);
                      setBotReplyMessage(null);
                    }}
                    style={{
                      border: "1px solid #cbd5e1",
                      borderRadius: 8,
                      padding: "8px 10px",
                      fontSize: 13,
                      background: "#fff",
                    }}
                  >
                    {BOT_REPLY_TEMPLATE_OPTIONS.map((option) => (
                      <option key={option.key} value={option.key}>
                        {option.label} ({option.key})
                      </option>
                    ))}
                  </select>
                </label>
                {(["EN", "FR", "MG"] as ReplyLang[]).map((lang) => (
                  <label key={lang} style={{ display: "grid", gap: 4 }}>
                    <span
                      style={{
                        fontSize: 12,
                        color: "#334155",
                        fontWeight: 700,
                      }}
                    >
                      {lang}
                    </span>
                    <textarea
                      value={botReplyTemplates[lang]}
                      onChange={(e) =>
                        setBotReplyTemplates((prev) => ({
                          ...prev,
                          [lang]: e.target.value,
                        }))
                      }
                      rows={3}
                      style={{
                        width: "100%",
                        border: "1px solid #cbd5e1",
                        borderRadius: 8,
                        padding: "8px 10px",
                        fontSize: 13,
                        fontFamily: "inherit",
                      }}
                    />
                  </label>
                ))}
                <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                  <button
                    onClick={updateBotReplyTemplate}
                    disabled={savingBotReply}
                    style={{
                      border: 0,
                      borderRadius: 8,
                      padding: "8px 12px",
                      background: "#0f766e",
                      color: "#fff",
                      fontWeight: 700,
                      cursor: savingBotReply ? "not-allowed" : "pointer",
                      opacity: savingBotReply ? 0.7 : 1,
                    }}
                  >
                    {savingBotReply ? "Saving..." : "Update Bot Reply"}
                  </button>
                  {botReplyMessage && (
                    <span style={{ fontSize: 12, color: "#334155" }}>
                      {botReplyMessage}
                    </span>
                  )}
                </div>
              </div>

              <div
                style={{
                  marginTop: 18,
                  display: "grid",
                  gap: 8,
                  maxWidth: 760,
                }}
              >
                <h3 style={{ margin: "0 0 2px" }}>Admin Users</h3>
                <p style={{ margin: 0, color: "#64748b", fontSize: 12 }}>
                  Create ADMIN/REVIEWER users and update existing roles.
                </p>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: isMobile ? "1fr" : "1fr 1fr",
                    gap: 8,
                  }}
                >
                  <input
                    placeholder="Full name"
                    value={newAdminName}
                    onChange={(e) => setNewAdminName(e.target.value)}
                    style={{
                      border: "1px solid #cbd5e1",
                      borderRadius: 8,
                      padding: "8px 10px",
                      fontSize: 13,
                    }}
                  />
                  <input
                    placeholder="Email"
                    value={newAdminEmail}
                    onChange={(e) => setNewAdminEmail(e.target.value)}
                    style={{
                      border: "1px solid #cbd5e1",
                      borderRadius: 8,
                      padding: "8px 10px",
                      fontSize: 13,
                    }}
                  />
                  <input
                    type="password"
                    placeholder="Temporary password"
                    value={newAdminPassword}
                    onChange={(e) => setNewAdminPassword(e.target.value)}
                    style={{
                      border: "1px solid #cbd5e1",
                      borderRadius: 8,
                      padding: "8px 10px",
                      fontSize: 13,
                    }}
                  />
                  <select
                    value={newAdminRole}
                    onChange={(e) =>
                      setNewAdminRole(e.target.value as "ADMIN" | "REVIEWER")
                    }
                    style={{
                      border: "1px solid #cbd5e1",
                      borderRadius: 8,
                      padding: "8px 10px",
                      fontSize: 13,
                      background: "#fff",
                    }}
                  >
                    <option value="REVIEWER">REVIEWER</option>
                    <option value="ADMIN">ADMIN</option>
                  </select>
                </div>
                <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                  <button
                    onClick={createAdminUser}
                    disabled={savingAdminUser}
                    style={{
                      border: 0,
                      borderRadius: 8,
                      padding: "8px 12px",
                      background: "#7c3aed",
                      color: "#fff",
                      fontWeight: 700,
                      cursor: savingAdminUser ? "not-allowed" : "pointer",
                      opacity: savingAdminUser ? 0.7 : 1,
                    }}
                  >
                    {savingAdminUser ? "Creating..." : "Create User"}
                  </button>
                  {adminUserMessage && (
                    <span style={{ fontSize: 12, color: "#334155" }}>
                      {adminUserMessage}
                    </span>
                  )}
                </div>

                <div style={{ overflowX: "auto" }}>
                  <table
                    width="100%"
                    cellPadding={8}
                    style={{ borderCollapse: "collapse", minWidth: 580 }}
                  >
                    <thead>
                      <tr
                        style={{
                          textAlign: "left",
                          borderBottom: "1px solid #e2e8f0",
                        }}
                      >
                        <th>Name</th>
                        <th>Email</th>
                        <th>Role</th>
                        <th>Created</th>
                      </tr>
                    </thead>
                    <tbody>
                      {adminUsers.map((user) => (
                        <tr
                          key={user.id}
                          style={{ borderBottom: "1px solid #f1f5f9" }}
                        >
                          <td>{user.name}</td>
                          <td>{user.email}</td>
                          <td>
                            <select
                              value={user.role}
                              onChange={(e) =>
                                updateAdminUserRole(
                                  user.id,
                                  e.target.value as
                                    | "OWNER"
                                    | "ADMIN"
                                    | "REVIEWER",
                                )
                              }
                              style={{
                                border: "1px solid #cbd5e1",
                                borderRadius: 8,
                                padding: "6px 8px",
                                fontSize: 12,
                                background: "#fff",
                              }}
                            >
                              <option value="OWNER">OWNER</option>
                              <option value="ADMIN">ADMIN</option>
                              <option value="REVIEWER">REVIEWER</option>
                            </select>
                          </td>
                          <td>{new Date(user.createdAt).toLocaleString()}</td>
                        </tr>
                      ))}
                      {adminUsers.length === 0 && (
                        <tr>
                          <td
                            colSpan={4}
                            style={{
                              textAlign: "center",
                              color: "#64748b",
                              padding: 16,
                            }}
                          >
                            No admin users available.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              <div
                style={{
                  marginTop: 18,
                  display: "grid",
                  gap: 8,
                  maxWidth: 760,
                }}
              >
                <h3 style={{ margin: "0 0 2px" }}>Admin Users</h3>
                <p style={{ margin: 0, color: "#64748b", fontSize: 12 }}>
                  Create ADMIN/REVIEWER users and update existing roles.
                </p>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: isMobile ? "1fr" : "1fr 1fr",
                    gap: 8,
                  }}
                >
                  <input
                    placeholder="Full name"
                    value={newAdminName}
                    onChange={(e) => setNewAdminName(e.target.value)}
                    style={{
                      border: "1px solid #cbd5e1",
                      borderRadius: 8,
                      padding: "8px 10px",
                      fontSize: 13,
                    }}
                  />
                  <input
                    placeholder="Email"
                    value={newAdminEmail}
                    onChange={(e) => setNewAdminEmail(e.target.value)}
                    style={{
                      border: "1px solid #cbd5e1",
                      borderRadius: 8,
                      padding: "8px 10px",
                      fontSize: 13,
                    }}
                  />
                  <input
                    type="password"
                    placeholder="Temporary password"
                    value={newAdminPassword}
                    onChange={(e) => setNewAdminPassword(e.target.value)}
                    style={{
                      border: "1px solid #cbd5e1",
                      borderRadius: 8,
                      padding: "8px 10px",
                      fontSize: 13,
                    }}
                  />
                  <select
                    value={newAdminRole}
                    onChange={(e) =>
                      setNewAdminRole(e.target.value as "ADMIN" | "REVIEWER")
                    }
                    style={{
                      border: "1px solid #cbd5e1",
                      borderRadius: 8,
                      padding: "8px 10px",
                      fontSize: 13,
                      background: "#fff",
                    }}
                  >
                    <option value="REVIEWER">REVIEWER</option>
                    <option value="ADMIN">ADMIN</option>
                  </select>
                </div>
                <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                  <button
                    onClick={createAdminUser}
                    disabled={savingAdminUser}
                    style={{
                      border: 0,
                      borderRadius: 8,
                      padding: "8px 12px",
                      background: "#7c3aed",
                      color: "#fff",
                      fontWeight: 700,
                      cursor: savingAdminUser ? "not-allowed" : "pointer",
                      opacity: savingAdminUser ? 0.7 : 1,
                    }}
                  >
                    {savingAdminUser ? "Creating..." : "Create User"}
                  </button>
                  {adminUserMessage && (
                    <span style={{ fontSize: 12, color: "#334155" }}>
                      {adminUserMessage}
                    </span>
                  )}
                </div>

                <div style={{ overflowX: "auto" }}>
                  <table
                    width="100%"
                    cellPadding={8}
                    style={{ borderCollapse: "collapse", minWidth: 580 }}
                  >
                    <thead>
                      <tr
                        style={{
                          textAlign: "left",
                          borderBottom: "1px solid #e2e8f0",
                        }}
                      >
                        <th>Name</th>
                        <th>Email</th>
                        <th>Role</th>
                        <th>Created</th>
                      </tr>
                    </thead>
                    <tbody>
                      {adminUsers.map((user) => (
                        <tr
                          key={user.id}
                          style={{ borderBottom: "1px solid #f1f5f9" }}
                        >
                          <td>{user.name}</td>
                          <td>{user.email}</td>
                          <td>
                            <select
                              value={user.role}
                              onChange={(e) =>
                                updateAdminUserRole(
                                  user.id,
                                  e.target.value as
                                    | "OWNER"
                                    | "ADMIN"
                                    | "REVIEWER",
                                )
                              }
                              style={{
                                border: "1px solid #cbd5e1",
                                borderRadius: 8,
                                padding: "6px 8px",
                                fontSize: 12,
                                background: "#fff",
                              }}
                            >
                              <option value="OWNER">OWNER</option>
                              <option value="ADMIN">ADMIN</option>
                              <option value="REVIEWER">REVIEWER</option>
                            </select>
                          </td>
                          <td>{new Date(user.createdAt).toLocaleString()}</td>
                        </tr>
                      ))}
                      {adminUsers.length === 0 && (
                        <tr>
                          <td
                            colSpan={4}
                            style={{
                              textAlign: "center",
                              color: "#64748b",
                              padding: 16,
                            }}
                          >
                            No admin users available.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </section>
          </section>
        </div>
      </div>

      {previewUrl && (
        <div
          onClick={() => setPreviewUrl(null)}
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(15,23,42,0.78)",
            display: "grid",
            placeItems: "center",
            padding: 20,
            zIndex: 9999,
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              background: "#fff",
              padding: 16,
              borderRadius: 12,
              maxWidth: "90vw",
              maxHeight: "90vh",
              boxShadow: "0 20px 60px rgba(0,0,0,0.35)",
            }}
          >
            <div
              style={{
                marginBottom: 8,
                display: "flex",
                justifyContent: "space-between",
                gap: 8,
                alignItems: "center",
              }}
            >
              <strong>QR Preview</strong>
              <button
                onClick={() => setPreviewUrl(null)}
                style={{
                  border: "1px solid #cbd5e1",
                  borderRadius: 8,
                  padding: "5px 10px",
                }}
              >
                Close
              </button>
            </div>

            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={previewUrl}
              alt="QR Preview"
              style={{ maxWidth: "80vw", maxHeight: "75vh" }}
            />
          </div>
        </div>
      )}
    </main>
  );
}
