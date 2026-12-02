import type { Config, Context } from "@netlify/functions"

// Заявка с сайта → CRM-форма Битрикс24 заказчика (форма №113).
// Лид создаёт сам Битрикс по настройкам этой формы: ответственный, уведомления,
// источник задаются в Битрикс24 → CRM → CRM-формы → форма 113.
// Значения по умолчанию можно переопределить переменными окружения в Netlify.
const B24_ADDRESS = Netlify.env.get("B24_FORM_ADDRESS") || "https://home.bitrix24.kz"
const B24_FORM_ID = Netlify.env.get("B24_FORM_ID") || "113"
const B24_FORM_SEC = Netlify.env.get("B24_FORM_SEC") || "5cz6j4"

// Поле «Интересующая площадь, м2» в форме Битрикса и допустимые значения списка.
const AREA_FIELD = "LEAD_UF_CRM_1566653738376"
const AREA_VALUES = new Set(["2475", "2477", "2479", "2481", "2483", "2485"])

const digits = (s: unknown) => String(s ?? "").replace(/\D/g, "")

function formatPhone(raw: string) {
  let d = digits(raw)
  if (d.length === 11 && d.startsWith("8")) d = "7" + d.slice(1)
  if (d.length === 10) d = "7" + d
  if (d.length !== 11) return raw
  return `+${d[0]} (${d.slice(1, 4)}) ${d.slice(4, 7)}-${d.slice(7, 9)}-${d.slice(9)}`
}

export default async (req: Request, _context: Context) => {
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
  const area = AREA_VALUES.has(form.area) ? [form.area] : []

  const referer = req.headers.get("referer") || new URL(req.url).origin + "/"
  const now = Math.floor(Date.now() / 1000)
  const body = new FormData()
  body.set("id", B24_FORM_ID)
  body.set("sec", B24_FORM_SEC)
  body.set("lang", "ru")
  body.set("values", JSON.stringify({ CONTACT_NAME: [name], CONTACT_PHONE: [formatPhone(phone)], [AREA_FIELD]: area }))
  body.set("consents", JSON.stringify({ AGREEMENT_1: "Y" }))
  body.set("explicitConsents", JSON.stringify({ AGREEMENT_1: "Y" }))
  body.set("displayedSubmitAgreements", "{}")
  body.set("properties", "{}")
  body.set("entities", "[]")
  body.set("timeZoneOffset", "-300")
  body.set("security_sign", "")
  body.set("telemetry_sign", "")
  body.set("attemptId", crypto.randomUUID())
  body.set(
    "trace",
    JSON.stringify({
      url: referer,
      device: { isMobile: /Mobi/i.test(req.headers.get("user-agent") || "") },
      tags: { ts: now, list: {}, gclid: null },
      client: {},
      pages: { list: [[referer, now, "Сайт бизнес-центра CAPITAL"]] },
      gid: null,
      previous: { list: [] },
    }),
  )

  try {
    const res = await fetch(`${B24_ADDRESS}/bitrix/services/main/ajax.php?action=crm.site.form.fill`, {
      method: "POST",
      headers: { Origin: new URL(referer).origin, Referer: referer },
      body,
    })
    const data: any = await res.json().catch(() => ({}))
    if (!res.ok || data.status === "error" || (data.errors && data.errors.length) || data.data?.result === "error") {
      console.error("bitrix form fill failed:", res.status, JSON.stringify(data).slice(0, 1000))
      return Response.json({ ok: false, error: "crm" }, { status: 502 })
    }
    return Response.json({ ok: true })
  } catch (e) {
    console.error("bitrix form fill error:", (e as Error).message)
    return Response.json({ ok: false, error: "crm" }, { status: 502 })
  }
}

export const config: Config = { path: "/api/lead", method: "POST" }
