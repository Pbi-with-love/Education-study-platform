import { useSearchParams } from 'react-router';
import { CommunityNav } from '../components/layout/CommunityNav';
import { Page, PageHeader } from '../components/layout/Page';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../components/ui/tabs';
import { Feed, FollowersList, FollowingList, Suggestions } from '../features/social';

const TABS = [
  { id: 'feed', label: 'Feed' },
  { id: 'suggested', label: 'Suggested' },
  { id: 'following', label: 'Following' },
  { id: 'followers', label: 'Followers' },
];

export default function People({ myUserId }: { myUserId: string }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const raw = searchParams.get('tab');
  const activeTab = TABS.some((tab) => tab.id === raw) ? (raw ?? 'feed') : 'feed';

  return (
    <Page>
      <CommunityNav />
      <PageHeader title="People" description="What the people you follow share, and who follows you." />
      <div className="max-w-3xl">
        <Tabs
          value={activeTab}
          onValueChange={(next) => setSearchParams({ tab: next }, { replace: true })}
        >
          <TabsList className="mb-6 w-full sm:max-w-lg">
            {TABS.map((tab) => (
              <TabsTrigger key={tab.id} value={tab.id} className="px-2 sm:px-4">
                {tab.label}
              </TabsTrigger>
            ))}
          </TabsList>

          <TabsContent value="feed">
            {activeTab === 'feed' && <Feed myUserId={myUserId} />}
          </TabsContent>
          <TabsContent value="suggested">
            {activeTab === 'suggested' && <Suggestions />}
          </TabsContent>
          <TabsContent value="following">
            {activeTab === 'following' && <FollowingList />}
          </TabsContent>
          <TabsContent value="followers">
            {activeTab === 'followers' && <FollowersList />}
          </TabsContent>
        </Tabs>
      </div>
    </Page>
  );
}
