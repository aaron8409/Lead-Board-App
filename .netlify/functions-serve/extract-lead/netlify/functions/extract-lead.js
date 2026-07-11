var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// netlify/functions/extract-lead.js
var extract_lead_exports = {};
__export(extract_lead_exports, {
  handler: () => handler
});
module.exports = __toCommonJS(extract_lead_exports);
var handler = async (event) => {
  if (event.httpMethod !== "POST") {
    return { statusCode: 405, body: JSON.stringify({ error: "Method not allowed" }) };
  }
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    return {
      statusCode: 500,
      body: JSON.stringify({ error: "ANTHROPIC_API_KEY is not set in this site's environment variables." })
    };
  }
  let body;
  try {
    body = JSON.parse(event.body || "{}");
  } catch (e) {
    return { statusCode: 400, body: JSON.stringify({ error: "Invalid request body" }) };
  }
  const { imageBase64, mediaType, sourceList } = body;
  if (!imageBase64) {
    return { statusCode: 400, body: JSON.stringify({ error: "Missing imageBase64" }) };
  }
  const sources = Array.isArray(sourceList) && sourceList.length ? sourceList.join(", ") : "Referral";
  const prompt = `Look at this screenshot (could be a text message, Facebook message, website form submission, email, or call log) and pull out any car dealership lead info you can find. Respond with ONLY raw JSON, no markdown fences, no preamble, in exactly this shape:
{"name": "", "phone": "", "email": "", "source": "", "vehicleInterest": "", "note": ""}
- "phone": digits/format as shown, empty string if none visible.
- "email": empty string if none visible.
- "source": pick the single best match from this exact list: ${sources}. If genuinely unclear, use "Referral".
- "vehicleInterest": the specific vehicle they're asking about (year/make/model/trim if visible), empty string if none mentioned.
- "note": one short sentence summarizing what the person wants or asked about, in plain language, based only on what's visible in the image. Empty string if nothing relevant.
If you cannot find a name at all, leave "name" as empty string. Do not invent information that is not visible in the image.`;
  try {
    const anthropicRes = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01"
      },
      body: JSON.stringify({
        model: "claude-sonnet-5",
        max_tokens: 500,
        messages: [
          {
            role: "user",
            content: [
              { type: "image", source: { type: "base64", media_type: mediaType || "image/png", data: imageBase64 } },
              { type: "text", text: prompt }
            ]
          }
        ]
      })
    });
    if (!anthropicRes.ok) {
      const errText = await anthropicRes.text();
      return { statusCode: anthropicRes.status, body: JSON.stringify({ error: "Anthropic API error", detail: errText }) };
    }
    const data = await anthropicRes.json();
    const textBlock = (data.content || []).find((b) => b.type === "text");
    if (!textBlock) {
      return { statusCode: 502, body: JSON.stringify({ error: "No text in Claude's response" }) };
    }
    const cleaned = textBlock.text.replace(/```json|```/g, "").trim();
    const parsed = JSON.parse(cleaned);
    return {
      statusCode: 200,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(parsed)
    };
  } catch (err) {
    return { statusCode: 500, body: JSON.stringify({ error: "Extraction failed", detail: String(err) }) };
  }
};
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  handler
});
//# sourceMappingURL=extract-lead.js.map
