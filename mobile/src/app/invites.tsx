import { router } from 'expo-router';

import { InviteList } from '@/components/invite-list';
import { Screen } from '@/components/ui';

export default function Invites() {
  return (
    <Screen edges={[]}>
      <InviteList showEmpty onAccepted={() => router.dismissTo('/')} />
    </Screen>
  );
}
