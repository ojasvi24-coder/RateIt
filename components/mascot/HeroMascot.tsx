import { StarMascotIcon } from "./StarMascotIcon";

/** Small, occasional jump beside the hero headline. See globals.css .mascot-jump: the
 * animation is a 6s loop that is mostly still, with one brief jump, not continuous motion. */
export function HeroMascot({ className }: { className?: string }) {
  return (
    <span className={`mascot-jump inline-block ${className ?? ""}`} aria-hidden="true">
      <StarMascotIcon className="w-12 h-12 sm:w-14 sm:h-14" />
    </span>
  );
}
