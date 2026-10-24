import { Link } from "react-router-dom";
import { Panel } from "@/components/ui";

export function NotFoundPage() {
  return (
    <Panel title="404">
      <div className="p-10 text-center">
        <p className="text-[14px] text-ink">This page does not exist.</p>
        <Link to="/" className="mt-2 inline-block text-[12.5px] text-accent">Back to market overview</Link>
      </div>
    </Panel>
  );
}
