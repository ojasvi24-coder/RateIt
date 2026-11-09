import { HeadphonesIllustration } from "./HeadphonesIllustration";
import { ShoeIllustration } from "./ShoeIllustration";
import { GenericProductIllustration } from "./GenericProductIllustration";
import type { CategoryId } from "@/lib/types";

export function ProductIllustration({
  category,
  className,
}: {
  category: CategoryId;
  className?: string;
}) {
  if (category === "running_shoes") return <ShoeIllustration className={className} />;
  if (category === "headphones") return <HeadphonesIllustration className={className} />;
  return <GenericProductIllustration category={category} className={className} />;
}
