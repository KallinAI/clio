import type { RankOfferDTO } from "@clio/schema";
import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { space, type Theme, useTheme } from "@/lib/theme";
import { Placing } from "./Placing";

const keyOf = ({ why, list, thing }: RankOfferDTO) => `${why} ${list.id} ${thing.id}`;

/**
 * Questions about your ranked lists on a day: where something new goes, whether
 * something moves now that you did it again, and now and then a tie-breaker.
 */
export function RankOffers({ offers }: { offers: RankOfferDTO[] }) {
  const theme = useTheme();
  const styles = makeStyles(theme);
  /** Everything asked since the day was opened, in that order, so that no question takes the place of the one being answered. */
  const [known, setKnown] = useState(offers);
  /** Answered at least once. The day no longer offers these, but there may be more to say, or something to take back. */
  const [begun, setBegun] = useState<string[]>([]);
  const [closed, setClosed] = useState<string[]>([]);

  const more = offers.filter((offer) => !known.some((one) => keyOf(one) === keyOf(offer)));
  if (more.length > 0) setKnown([...known, ...more]);
  const offered = new Set([...offers.map(keyOf), ...begun]);
  const shown = known.filter((offer) => offered.has(keyOf(offer)) && !closed.includes(keyOf(offer)));

  if (shown.length === 0) return null;
  return (
    <View style={styles.block}>
      <Text style={styles.heading}>How does it compare?</Text>
      {shown.map((offer) => (
        <Placing
          key={keyOf(offer)}
          {...offer}
          start={offer.why === "new" ? "found" : offer.why === "again" ? "again" : "compare"}
          {...(offer.why === "new" ? { instead: "leave out" } : offer.why === "settle" ? { most: 1 } : {})}
          onBegin={() => setBegun((all) => [...new Set([...all, keyOf(offer)])])}
          onClose={() => setClosed([...closed, keyOf(offer)])}
        />
      ))}
    </View>
  );
}

function makeStyles(theme: Theme) {
  return StyleSheet.create({
    block: { gap: space.sm },
    heading: { color: theme.text, fontSize: 20, fontWeight: "700" },
  });
}
