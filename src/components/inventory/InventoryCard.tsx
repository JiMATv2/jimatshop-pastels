import { useNavigate } from "react-router-dom";
import { cn } from "@/lib/utils";

export type InventoryCardProps = {
  inventoryId: string;
  productId: string;
  productName: string;
  buyerName: string;
  price: number;
  originalPrice?: number;
  stockLevel: number;
  coverImageUrl: string;
  soldQty?: number;
  delay?: number;
};

export function InventoryCard({
  inventoryId,
  productId,
  productName,
  buyerName,
  price,
  originalPrice,
  stockLevel,
  coverImageUrl,
  soldQty,
  delay = 0,
}: InventoryCardProps) {
  const navigate = useNavigate();
  const displayPrice = typeof price === "number" ? price : Number(price);
  const displayOriginalPrice =
    typeof originalPrice === "number"
      ? originalPrice
      : originalPrice != null
        ? Number(originalPrice)
        : null;
  const showOriginalPrice =
    typeof displayOriginalPrice === "number" &&
    Number.isFinite(displayOriginalPrice) &&
    displayOriginalPrice > displayPrice;

  return (
    <div
      className={cn("jimat-card animate-slide-up cursor-pointer")}
      style={{ animationDelay: `${delay}ms` }}
      onClick={() =>
        navigate(inventoryId ? `/inventory/${inventoryId}` : `/product/${productId}`)
      }
    >
      <div className="relative p-3">
        <div className="aspect-square bg-muted rounded-xl mb-3 flex items-center justify-center overflow-hidden">
          <img
            src={coverImageUrl || "https://via.placeholder.com/400"}
            alt={productName}
            className="w-full h-full object-cover"
          />
        </div>

        <div className="space-y-1">
          <h4 className="text-sm font-medium text-foreground line-clamp-2 min-h-[2.5rem]">
            {productName}
          </h4>
          <p className="text-xs text-muted-foreground line-clamp-1">{buyerName}</p>
          <p className="text-xs text-muted-foreground">Stock: {stockLevel}</p>
          {typeof soldQty === "number" ? (
            <p className="text-xs text-muted-foreground">Sold: {soldQty}</p>
          ) : null}

          <div className="flex items-center justify-between pt-2">
            <div className="flex items-baseline gap-1.5">
              <span className="text-base font-bold text-primary">
                RM{Number.isFinite(displayPrice) ? displayPrice.toFixed(2) : "0.00"}
              </span>
              {showOriginalPrice && (
                <span className="text-xs text-muted-foreground line-through">
                  RM{displayOriginalPrice.toFixed(2)}
                </span>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}


