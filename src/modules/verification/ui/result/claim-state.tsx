import { Check, CircleDashed, CircleSlash, Contrast, MessageSquare, X, type LucideIcon } from "lucide-react";
import type { GeminiClaimAssessment } from "../../domain/source-review.ts";

/**
 * Each claim state differs by line style, icon and words at once; colour only
 * repeats them (see the "States" sheet of the redesign canvas).
 */
export interface ClaimStateStyle {
  Icon: LucideIcon;
  /** Text colour for the label and icon. */
  text: string;
  /** Soft background for chips and number badges. */
  soft: string;
}

export const CLAIM_STATE: Record<GeminiClaimAssessment, ClaimStateStyle> = {
  SUPPORTED: { Icon: Check, text: "text-supported", soft: "bg-supported-soft" },
  CONTRADICTED: { Icon: X, text: "text-contradicted", soft: "bg-contradicted-soft" },
  MIXED: { Icon: Contrast, text: "text-mixed", soft: "bg-mixed-soft" },
  UNVERIFIED: { Icon: CircleDashed, text: "text-unverified", soft: "bg-unverified-soft" },
  NOT_APPLICABLE: { Icon: MessageSquare, text: "text-opinion", soft: "bg-opinion-soft" },
};

/** Text that no claim covers. */
export const UNCHECKED_STATE: ClaimStateStyle = { Icon: CircleSlash, text: "text-unverified", soft: "bg-unverified-soft" };

/** Order of the summary chips: what needs attention first. */
export const STATE_ORDER: readonly GeminiClaimAssessment[] = ["CONTRADICTED", "MIXED", "UNVERIFIED", "SUPPORTED", "NOT_APPLICABLE"];

export function StateLabel({ assessment, label, className = "" }: { assessment: GeminiClaimAssessment; label: string; className?: string }) {
  const { Icon, text } = CLAIM_STATE[assessment];
  return (
    <span className={`inline-flex items-center gap-1.5 font-semibold ${text} ${className}`}>
      <Icon size={15} strokeWidth={2.2} aria-hidden="true" className="shrink-0" />
      {label}
    </span>
  );
}
