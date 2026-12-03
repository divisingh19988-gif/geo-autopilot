// Phrases that mark text as unedited model output. Kept short on purpose:
// every entry is either a model talking about itself or a cliche that real
// editors cut on sight, so a hit is worth a human look. Matched
// case-insensitively against the plain body text, with curly apostrophes
// folded to straight ones first.
export const AI_TELL_PHRASES: readonly string[] = [
  "as an ai",
  "as a language model",
  "as of my last update",
  "i cannot",
  "i hope this helps",
  "in today's fast-paced world",
  "in today's digital landscape",
  "in the ever-evolving",
  "delve into",
  "it's important to note",
  "it is important to note",
  "in conclusion,",
  "unlock the power",
  "game-changer",
  "navigating the complexities",
  "a testament to",
  "tapestry",
  "embark on",
];
