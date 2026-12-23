/* This page is used by the Wrapped script to render the Wrapped so that pictures of each slide can be used to create the Wrapped email as inline images. */

import { useEffect, useLayoutEffect, useState } from "react";
import {
  shareCardProps,
  WrappedShareCard,
  WrappedSlides,
} from "~/components/wrapped/shared-components";
import { type SlideData } from "~/lib/wrapped";

declare global {
  interface Window {
    renderWrapped?: (data: SlideData) => void;
  }
}

export default function WrappedRender() {
  const [data, setData] = useState<SlideData | null>(null);
  useEffect(() => {
    window.renderWrapped = setData;
  }, []);
  // Lazy pictures below the screen never load, so the script would wait forever.
  useLayoutEffect(() => {
    for (const img of document.images) img.loading = "eager";
  }, [data]);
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
