import { StyleSheet, Text, type StyleProp, type TextStyle } from 'react-native';

import { QUOTE_SOURCE, quoteFor, type QuoteMoment } from '@/core/quotes';
import { dateKeyInTimeZone, deviceTimeZone } from '@/core/tasks';
import { space, useColors } from '@/lib/theme';

/** One line from the book, the same all day. */
export function Quote({ moment, style }: { moment: QuoteMoment; style?: StyleProp<TextStyle> }) {
  const c = useColors();
  return (
    <Text style={[styles.quote, { color: c.textMuted }, style]}>
      <Text style={styles.words}>“{quoteFor(moment, dateKeyInTimeZone(new Date(), deviceTimeZone()))}”</Text> {QUOTE_SOURCE}
    </Text>
  );
}

const styles = StyleSheet.create({
  quote: { fontSize: 13, lineHeight: 19, marginBottom: space.md },
  words: { fontStyle: 'italic' },
});
