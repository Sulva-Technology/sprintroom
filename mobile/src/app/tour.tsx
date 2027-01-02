import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { AccessibilityInfo, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { TourScene } from '@/components/tour-scenes';
import { Body, Button, Screen, Title } from '@/components/ui';
import { afterStep, TOUR } from '@/core/tour';
import { radius, space, useColors } from '@/lib/theme';
import { readTour, saveTour } from '@/lib/tour';
import { useUserId } from '@/providers/auth';

/** Opens by itself the first time someone reaches My Day, and from More after that. */
export default function Tour() {
  const c = useColors();
  const userId = useUserId();
  const [at, setAt] = useState(() => {
    const saved = readTour(userId);
    return typeof saved === 'number' ? saved : 0;
  });
  const step = TOUR[at];
  const last = at === TOUR.length - 1;

  // Leaving half way, by any route, keeps the place.
  const show = (next: number) => {
    saveTour(userId, next);
    setAt(next);
  };
  useEffect(() => {
    AccessibilityInfo.announceForAccessibility(`Step ${at + 1} of ${TOUR.length}. ${TOUR[at].title}`);
  }, [at]);

  const finish = () => {
    saveTour(userId, 'done');
    router.dismissTo('/');
  };
  const next = () => (last ? finish() : show(at + 1));

  const tryIt = () => {
    if (!step.tryIt) return;
    const { href } = step.tryIt;
    const following = afterStep(at);
    saveTour(userId, following);
    // Tabs sit underneath, so the tour closes. Other screens open on top and lead back to the next step.
    if (href === '/' || href.startsWith('/focus')) {
      router.dismissTo(href);
    } else if (following === 'done') {
      router.replace(href);
    } else {
      router.push(href);
      setAt(at + 1);
    }
  };

  return (
    <Screen scroll={false} contentStyle={styles.page}>
      <View style={styles.top}>
        <View
          style={styles.dots}
          accessible
          accessibilityRole="progressbar"
          accessibilityLabel={`Step ${at + 1} of ${TOUR.length}`}
          accessibilityValue={{ min: 1, max: TOUR.length, now: at + 1 }}>
          {TOUR.map((s, i) => (
            <View key={s.id} style={[styles.dot, { backgroundColor: i <= at ? c.primary : c.inset }]} />
          ))}
        </View>
        {last ? null : (
          <Pressable accessibilityRole="button" accessibilityLabel="Skip the tour" onPress={finish} hitSlop={8} style={styles.skip}>
            <Text style={{ color: c.textMuted, fontSize: 16, fontWeight: '600' }}>Skip</Text>
          </Pressable>
        )}
      </View>

      <ScrollView key={step.id} style={styles.list} contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
        <Title subtitle={step.intro}>{step.title}</Title>
        <TourScene id={step.id} />
        {step.how.length ? (
          <View style={styles.how}>
            {step.how.map((line, i) => (
              <View key={line} style={styles.line}>
                <View style={[styles.number, { backgroundColor: c.primarySoft }]}>
                  <Text maxFontSizeMultiplier={1.2} style={{ color: c.primary, fontSize: 15, fontWeight: '700' }}>
                    {i + 1}
                  </Text>
                </View>
                <Body style={styles.flex}>{line}</Body>
              </View>
            ))}
          </View>
        ) : null}
        {step.tryIt ? <Button label={step.tryIt.label} variant="secondary" onPress={tryIt} style={{ marginTop: space.xl }} /> : null}
      </ScrollView>

      <View style={styles.bottom}>
        {at > 0 ? <Button label="Back" variant="ghost" onPress={() => show(at - 1)} /> : null}
        <Button label={at === 0 ? 'Show me how' : last ? 'Done' : 'Next'} onPress={next} style={styles.flex} />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  page: { paddingTop: space.sm },
  top: { flexDirection: 'row', alignItems: 'center', gap: space.lg, minHeight: 44, marginBottom: space.md },
  dots: { flex: 1, flexDirection: 'row', gap: 6 },
  dot: { flex: 1, height: 5, borderRadius: radius.pill },
  skip: { minHeight: 44, justifyContent: 'center' },
  // As wide as the phone, so the panes' shadows aren't cut off at the sides.
  list: { flex: 1, marginHorizontal: -space.lg },
  body: { paddingHorizontal: space.lg, paddingBottom: space.xl },
  how: { gap: space.lg, marginTop: space.xl },
  line: { flexDirection: 'row', gap: space.md, alignItems: 'flex-start' },
  number: { width: 28, height: 28, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', marginTop: -3 },
  bottom: { flexDirection: 'row', gap: space.sm, paddingTop: space.md },
});
