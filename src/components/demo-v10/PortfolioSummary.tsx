import type { ReactNode } from "react";
import { IconCoins, IconDeposit, IconShield, IconTrend } from "../Icons";
import "../../styles/overview-ban2.css";

type SummaryProps = {
  assetsLabel:string; assets:string; valueComplete:boolean; contributedLabel:string;
  gainLabel:string|null; gainPctLabel:string|null; gainPositive:boolean;
  text:{contributedByYou:string;currentValue:string;realGain:string;gainUnavailable:string};
  member?:boolean;
  ownerPriceAction?:ReactNode;
};
/** Shared presentation only: no database, mutation, routing or export access. */
export default function PortfolioSummary({assetsLabel,assets,valueComplete,contributedLabel,gainLabel,gainPctLabel,gainPositive,text,member=false,ownerPriceAction}:SummaryProps){
  return (<div className="ovb2-summary">
            <section className="ovb2-card ovb2-hero" aria-label={assetsLabel}>
              <div className="ovb2-k"><IconShield />{assetsLabel}</div>
              <div className={"ovb2-big"+(member?" mu4-total":"")}>{assets}</div>
              {gainLabel ? (
                <div className="ovb2-pnl-row">
                  <span className={gainPositive ? "ovb2-pnl-pill mwj-hero-pill up" : "ovb2-pnl-pill mwj-hero-pill down"}>
                    {gainLabel}{gainPctLabel ? <> <span>{gainPctLabel}</span></> : null}
                  </span>
                </div>
              ) : null}
              {!member ? ownerPriceAction : null}
            </section>
            <dl className="ovb2-comp mwj-portfolio-stats">
              <div><IconDeposit /><dt>{text.contributedByYou}</dt><dd>{contributedLabel}</dd></div>
              <div><IconCoins /><dt>{text.currentValue}</dt><dd>{valueComplete ? assets : "—"}</dd></div>
              <div>
                <IconTrend />
                <dt>{text.realGain}</dt>
                <dd className={gainLabel ? (gainPositive ? "up" : "down") : undefined}>
                  {gainLabel ?? text.gainUnavailable}
                </dd>
              </div>
            </dl>
          </div>);
}
