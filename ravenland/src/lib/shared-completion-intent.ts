export function sharedCompletionIntent(text: string, quarter: string) {
  if (
    /[?"“”]|\b(?:not|never|don.t|yesterday|tomorrow|maybe|if|can we|could we)\b/i.test(
      text,
    )
  )
    return null;
  const v = text.trim().replace(/[.!]+$/, "");
  const next = ["Morning", "Day", "Evening", "Night"][
    (["Morning", "Day", "Evening", "Night"].indexOf(quarter) + 1) % 4
  ];
  const finish =
    /(?:^|[,.!]\s*)(?:please )?(?:return to camp and )?(?:complete|finish|close) (?:the |this |current )?(?:(Morning|Day|Evening|Night)(?: quarter(?:[- ]day)?)?|quarter[- ]?day|quarter)$/i.exec(
      v,
    );
  const advance =
    /(?:^|[.!]\s*)(?:please )?advance to (Morning|Day|Evening|Night)$/i.exec(v);
  if (!finish && !advance) return null;
  const declared = /everything for (?:the )?(Morning|Day|Evening|Night)/i.exec(
    v,
  );
  if (
    (declared && declared[1].toLowerCase() !== quarter.toLowerCase()) ||
    (finish?.[1] && finish[1].toLowerCase() !== quarter.toLowerCase())
  )
    return { error: "Only the current " + quarter + " can be completed." };
  if (advance && advance[1].toLowerCase() !== next.toLowerCase())
    return { error: "The next legal transition is " + next + "." };
  return { error: null };
}
