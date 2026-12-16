/* This page is used by the Wrapped script to render the Wrapped so that pictures of each slide can be used to create the Wrapped email as inline images. */

import { useEffect, useState } from "react";
import {
  shareCardProps,
  WrappedShareCard,
  WrappedSlides,
} from "~/components/wrapped/shared-components";
import { type RouterOutputs } from "~/utils/api";

type WrappedData = RouterOutputs["wrapped"]["hacker"];

declare global {
  interface Window {
    renderWrapped?: (data: WrappedData) => void;
  }
}

export default function WrappedRender() {
  const [data, setData] = useState<WrappedData | null>(null);
  useEffect(() => {
    window.renderWrapped = setData;
  }, []);
  if (!data) return null;
  return (
    <div className="w-[563px]">
      <div id="email">
        <WrappedSlides data={data} view="email" portalHref="/live?wrapped=1" />
      </div>
      <div id="share" className="w-[499px]">
        <WrappedShareCard {...shareCardProps(data)} />
      </div>
    </div>
  );
}
