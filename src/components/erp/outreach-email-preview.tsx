/** Finds every draft, scheduled and sent mail to this address in the hello@ mailbox. */
export const gmailSearchUrl = (email: string | null) =>
  `https://mail.google.com/mail/?authuser=hello@visualsquare.com#search/${encodeURIComponent(
    `to:${email} (in:drafts OR in:scheduled OR in:sent)`,
  )}`;

export function EmailHolds({ holds }: { holds: string[] }) {
  return (
    <section
      aria-labelledby="holds"
      className="ui-card border-[#d8c2bd] bg-[#fff8f6] p-5"
    >
      <h2 id="holds" className="font-semibold text-[#8A1F1F]">
        발송 보류
      </h2>
      <ul className="mt-2 list-disc space-y-1 pl-5 leading-6">
        {holds.map((hold) => (
          <li key={hold}>{hold}</li>
        ))}
      </ul>
    </section>
  );
}

export function EmailPreview({ html, text }: { html: string; text: string }) {
  return (
    <>
      <div className="grid items-start gap-8 xl:grid-cols-[minmax(0,1fr)_auto]">
        <Preview title="컴퓨터" html={html} width={680} />
        <Preview title="휴대폰" html={html} width={375} />
      </div>

      <details className="ui-card p-5">
        <summary className="cursor-pointer font-semibold">일반 텍스트 버전</summary>
        <pre className="mt-4 whitespace-pre-wrap break-words font-sans leading-6">
          {text}
        </pre>
      </details>
    </>
  );
}

/** The sandbox keeps links inert, so looking here never counts as a visit. */
function Preview({
  title,
  html,
  width,
}: {
  title: string;
  html: string;
  width: number;
}) {
  return (
    <section className="min-w-0">
      <h2 className="mb-3 font-semibold">{title}</h2>
      <iframe
        title={`${title} 메일 미리보기`}
        sandbox=""
        srcDoc={`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><base target="_blank"><body style="margin:16px;background:#fff">${html}`}
        style={{ width }}
        className="h-[1040px] max-w-full border border-[var(--border)] bg-white"
      />
    </section>
  );
}
