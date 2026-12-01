import type { Config, Context } from "@netlify/functions"

// Заявка с сайта → лид в Битрикс24.
// Переменные окружения в Netlify (Site configuration → Environment variables, scope: Functions):
//   BITRIX_WEBHOOK_URL  — входящий вебхук, например https://xxx.bitrix24.kz/rest/1/abc123/
//   BITRIX_ASSIGNED_ID  — (необязательно) ID сотрудника-ответственного в Битрикс24
//   LEAD_PHONE          — (необязательно) номер ответственного, по нему ищется сотрудник,
//                         если BITRIX_ASSIGNED_ID не задан. По умолчанию +7 702 137 7400.

const digits = (s: unknown) => String(s ?? "").replace(/\D/g, "")

async function bitrix(base: string, method: string, body: unknown) {
  const res = await fetch(`${base.replace(/\/?$/, "/")}${method}.json`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok || data.error) throw new Error(`${method}: ${data.error_description || data.error || res.status}`)
  return data.result
}

async function findAssignee(base: string, phone: string): Promise<number | undefined> {
  const want = digits(phone).slice(-10)
  try {
    const users = await bitrix(base, "user.get", { FILTER: { ACTIVE: true } })
    const hit = (users as any[]).find((u) =>
      [u.PERSONAL_MOBILE, u.WORK_PHONE, u.PERSONAL_PHONE, u.UF_PHONE_INNER]
        .some((p) => want && digits(p).endsWith(want)),
    )
    return hit ? Number(hit.ID) : undefined
  } catch (e) {
    console.warn("user lookup failed:", (e as Error).message)
    return undefined
  }
}

export default async (req: Request, _context: Context) => {
  if (req.method !== "POST") return new Response("Method Not Allowed", { status: 405 })

  const type = req.headers.get("content-type") || ""
  const form: Record<string, string> = type.includes("application/json")
    ? await req.json()
    : Object.fromEntries(new URLSearchParams(await req.text()))

  // Поле-ловушка для ботов: люди его не видят и не заполняют.
  if (form.company) return Response.json({ ok: true })

  const name = (form.name || "").trim().slice(0, 80)
  const phone = (form.phone || "").trim().slice(0, 30)
  if (name.length < 2 || digits(phone).length < 10) {
    return Response.json({ ok: false, error: "invalid" }, { status: 400 })
  }

  const base = Netlify.env.get("BITRIX_WEBHOOK_URL")
  if (!base) {
    console.error("BITRIX_WEBHOOK_URL is not set")
    return Response.json({ ok: false, error: "not_configured" }, { status: 500 })
  }

  const assignedEnv = Netlify.env.get("BITRIX_ASSIGNED_ID")
  const assignee = assignedEnv
    ? Number(assignedEnv)
    : await findAssignee(base, Netlify.env.get("LEAD_PHONE") || "+77021377400")

  const area = (form.area || "").trim()
  const comments = [
    area && `Площадь: ${area}`,
    form.description && `Комментарий: ${form.description}`,
    `Источник: сайт ${new URL(req.url).host}`,
  ].filter(Boolean).join("<br>")

  try {
    const id = await bitrix(base, "crm.lead.add", {
      fields: {
        TITLE: `Заявка с сайта CAPITAL — ${name}`,
        NAME: name,
        PHONE: [{ VALUE: phone, VALUE_TYPE: "WORK" }],
        SOURCE_ID: "WEB",
        SOURCE_DESCRIPTION: "Форма на сайте бизнес-центра CAPITAL",
        COMMENTS: comments,
        ...(assignee ? { ASSIGNED_BY_ID: assignee } : {}),
      },
      params: { REGISTER_SONET_EVENT: "Y" },
    })
    return Response.json({ ok: true, id })
  } catch (e) {
    console.error("lead create failed:", (e as Error).message)
    return Response.json({ ok: false, error: "crm" }, { status: 502 })
  }
}

export const config: Config = { path: "/api/lead", method: "POST" }
