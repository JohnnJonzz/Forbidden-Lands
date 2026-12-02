"use client";
import { useState } from "react";
import { allowPanelClose } from "./rule-draft-guard";
import { RulesLibrary } from "./rules-library";
import { SourcebookLibraryPanel } from "./sourcebook-library";
// Restore the existing browser and administration panels; permissions remain server-side.
export function CampaignRulesLibrary({
  campaignId,
  isTableGM,
}: {
  campaignId: string;
  isTableGM: boolean;
}) {
  const [manage, setManage] = useState(false);
  return (
    <section aria-label="Campaign Rules Library">
      <h2>Rules Library</h2>
      {isTableGM && (
        <div className="source-actions">
          <button
            className="quiet-button"
            onClick={() => {
              if (allowPanelClose("sourcebook-library")) setManage(false);
            }}
          >
            Browse and search rules
          </button>
          <button className="quiet-button" onClick={() => setManage(true)}>
            Manage documents and custom rules
          </button>
        </div>
      )}
      {manage && isTableGM ? (
        <SourcebookLibraryPanel campaignId={campaignId} localGM />
      ) : (
        <RulesLibrary campaignId={campaignId} />
      )}
    </section>
  );
}
