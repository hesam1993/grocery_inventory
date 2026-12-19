"use client";

import { useState } from "react";

import { changeStock } from "./actions";
import { useProductSubmission } from "./use-product-submission";

export function StockForm({
  householdId,
  actorId,
  productId,
  unit,
  version,
  restockOnly = false,
}: {
  householdId: number;
  actorId: string;
  productId: number;
  unit: string;
  version: string;
  restockOnly?: boolean;
}) {
  const { action, result, pending, retry } = useProductSubmission(
    changeStock,
    restockOnly ? "/shopping-list" : "/inventory",
  );
  const [movement, setMovement] = useState(restockOnly ? "restock" : "consume");
  const [amount, setAmount] = useState("");
  const [basis, setBasis] = useState({ unit, version });
  const review = result.status === "review";

  return (
    <form action={action} className="space-y-4">
      <fieldset className="space-y-4" disabled={pending || review || retry}>
        <legend className="text-lg font-semibold">
          {restockOnly ? "Record a purchase" : "Record a stock movement"}
        </legend>
        <input type="hidden" name="householdId" value={householdId} />
        <input type="hidden" name="actorId" value={actorId} />
        <input type="hidden" name="productId" value={productId} />
        <input type="hidden" name="unit" value={basis.unit} />
        <input type="hidden" name="version" value={basis.version} />
        {restockOnly ? (
          <input type="hidden" name="movement" value="restock" />
        ) : (
          <div className="grid gap-1">
            <label htmlFor="stock-movement">Movement</label>
            <select
              id="stock-movement"
              name="movement"
              value={movement}
              onChange={(event) => {
                setMovement(event.target.value);
                setAmount("");
                setBasis({ unit, version });
              }}
              className="rounded-md border p-2"
            >
              <option value="consume">Consume</option>
              <option value="restock">Restock</option>
              <option value="correction">Correct count</option>
            </select>
          </div>
        )}
        <div className="grid gap-1">
          <label htmlFor="stock-amount">
            {`${restockOnly ? "Amount bought" : movement === "correction" ? "Counted amount" : "Amount"} (${basis.unit})`}
          </label>
          <input
            id="stock-amount"
            name="amount"
            required
            inputMode={basis.unit === "each" ? "numeric" : "decimal"}
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            className="rounded-md border p-2"
          />
        </div>
      </fieldset>
      {"message" in result && <p role="alert">{result.message}</p>}
      {result.status === "session-expired" && (
        <a href="/login" target="_blank" rel="noopener" className="underline">
          Sign in in a new tab
        </a>
      )}
      {review ? (
        <button
          type="button"
          className="underline"
          onClick={() => window.location.reload()}
        >
          Review current stock
        </button>
      ) : (
        <button
          type="submit"
          disabled={pending}
          className="rounded-md bg-emerald-700 px-4 py-2 text-white disabled:opacity-50"
        >
          {pending
            ? "Saving…"
            : retry
              ? "Retry save"
              : restockOnly
                ? "Confirm restock"
                : "Save stock movement"}
        </button>
      )}
    </form>
  );
}
