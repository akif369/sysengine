import { z } from "zod";
const str = z.string().trim().min(1).max(120);
export async function extract(b) {
  const response = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    signal: AbortSignal.timeout(15000),
    headers: {
      Authorization: "Bearer " + process.env.OPENAI_API_KEY,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: "gpt-4.1-mini",
      response_format: { type: "json_object" },
      messages: [
        {
          role: "system",
          content:
            "Extract only explicit hospital form fields from the message. Return JSON with optional name (patient only), phone (digits), dob (YYYY-MM-DD), doctorName (without Dr), day (YYYY-MM-DD), slot (HH:mm 24h), title (follow-up). Never guess. Today is " +
            new Date().toLocaleDateString("en-CA", {
              timeZone: "Asia/Kolkata",
            }),
        },
        { role: "user", content: str.max(800).parse(b.message) },
      ],
    }),
  });
  return z
    .record(z.string(), str)
    .parse(JSON.parse((await response.json()).choices[0].message.content));
}
