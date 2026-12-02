// Отправка заявки с сайта напрямую в CRM-форму Битрикс24 заказчика (форма №113).
// Работает на любом хостинге: серверная часть не нужна.
// Ответственный, уведомления и источник лида настраиваются в Битрикс24:
// CRM → CRM-формы → форма 113.
(function () {
  var B24 = {
    address: "https://home.bitrix24.kz",
    id: "113",
    sec: "5cz6j4",
    areaField: "LEAD_UF_CRM_1566653738376",
    areaValues: ["2475", "2477", "2479", "2481", "2483", "2485"],
  };

  function digits(s) { return String(s || "").replace(/\D/g, ""); }

  function formatPhone(raw) {
    var d = digits(raw);
    if (d.length === 11 && d[0] === "8") d = "7" + d.slice(1);
    if (d.length === 10) d = "7" + d;
    if (d.length !== 11) return raw;
    return "+" + d[0] + " (" + d.slice(1, 4) + ") " + d.slice(4, 7) + "-" + d.slice(7, 9) + "-" + d.slice(9);
  }

  function uuid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return Date.now().toString(16) + "-" + Math.random().toString(16).slice(2);
  }

  window.capitalSendLead = async function (form) {
    var f = new FormData(form);
    // Поле-ловушка для ботов: люди его не видят и не заполняют.
    if (f.get("company")) return;

    var name = String(f.get("name") || "").trim().slice(0, 80);
    var phone = formatPhone(String(f.get("phone") || "").trim());
    var area = String(f.get("area") || "");
    var now = Math.floor(Date.now() / 1000);
    var url = location.href;

    var values = { CONTACT_NAME: [name], CONTACT_PHONE: [phone] };
    values[B24.areaField] = B24.areaValues.indexOf(area) >= 0 ? [area] : [];

    var body = new FormData();
    body.set("id", B24.id);
    body.set("sec", B24.sec);
    body.set("lang", "ru");
    body.set("values", JSON.stringify(values));
    body.set("consents", JSON.stringify({ AGREEMENT_1: "Y" }));
    body.set("explicitConsents", JSON.stringify({ AGREEMENT_1: "Y" }));
    body.set("displayedSubmitAgreements", "{}");
    body.set("properties", "{}");
    body.set("entities", "[]");
    body.set("timeZoneOffset", String(new Date().getTimezoneOffset()));
    body.set("security_sign", "");
    body.set("telemetry_sign", "");
    body.set("attemptId", uuid());
    body.set("trace", JSON.stringify({
      url: url,
      device: { isMobile: /Mobi/i.test(navigator.userAgent) },
      tags: { ts: now, list: {}, gclid: null },
      client: {},
      pages: { list: [[url, now, document.title]] },
      gid: null,
      previous: { list: [] },
    }));

    var res = await fetch(B24.address + "/bitrix/services/main/ajax.php?action=crm.site.form.fill", {
      method: "POST",
      body: body,
    });
    var data = {};
    try { data = await res.json(); } catch (e) {}
    if (!res.ok || data.status === "error" || (data.errors && data.errors.length) || (data.data && data.data.result === "error")) {
      throw new Error("bitrix: " + res.status);
    }
  };
})();
