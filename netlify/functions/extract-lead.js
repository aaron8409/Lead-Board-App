// Netlify Function: extract-lead
// Keeps your Anthropic API key on the server. The browser never sees it.
// Requires the ANTHROPIC_API_KEY environment variable to be set in
// Netlify: Site configuration > Environment variables.

export const handler = async (event) => {
  if (event.httpMethod !== "POST") {
    return { statusCode: 405, body: JSON.stringify({ error: "Method not allowed" }) };
  }

  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    return {
      statusCode: 500,
      body: JSON.stringify({ error: "ANTHROPIC_API_KEY is not set in this site's environment variables." }),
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
{"name": "", "phone": "", "email": "", "vehicle": "", "source": "", "note": ""}
- "phone": digits/format as shown, empty string if none visible.
- "email": empty string if none visible.
- "vehicle": the specific vehicle the person is interested in, as shown (include year/make/model/trim if visible, e.g. "2025 Ford Maverick"). Empty string if no vehicle is mentioned.
- "source": pick the single best match from this exact list: ${sources}. If genuinely unclear, use "Referral".
- "note": one short sentence summarizing what the person wants or asked about, in plain language, based only on what's visible in the image. Empty string if nothing relevant.
If you cannot find a name at all, leave "name" as empty string. Do not invent information that is not visible in the image.`;

  try {
    const anthropicRes = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: "claude-sonnet-5",
        max_tokens: 500,
        messages: [
          {
            role: "user",
            content: [
              { type: "image", source: { type: "base64", media_type: mediaType || "image/png", data: imageBase64 } },
              { type: "text", text: prompt },
            ],
          },
        ],
      }),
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
      body: JSON.stringify(parsed),
    };
  } catch (err) {
    return { statusCode: 500, body: JSON.stringify({ error: "Extraction failed", detail: String(err) }) };
  }
};
