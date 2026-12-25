import { useEffect, useRef } from 'react';
import { useSearchParams } from 'react-router';
import { CommunityNav } from '../components/layout/CommunityNav';
import { Page, PageHeader } from '../components/layout/Page';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../components/ui/tabs';
import { Feed, FollowersList, FollowingList, Ranking, Suggestions } from '../features/social';

const TABS = [
  { id: 'feed', label: 'Feed' },
  { id: 'suggested', label: 'Suggested' },
  { id: 'following', label: 'Following' },
  { id: 'followers', label: 'Followers' },
  { id: 'ranking', label: 'Ranking' },
];

export default function People({ myUserId }: { myUserId: string }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const raw = searchParams.get('tab');
  const activeTab = TABS.some((tab) => tab.id === raw) ? (raw ?? 'feed') : 'feed';

  const tabList = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const current = tabList.current?.querySelector('[aria-selected="true"]');
    if (typeof current?.scrollIntoView === 'function') {
      current.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  }, [activeTab]);

  return (
    <Page>
      <CommunityNav />
      <PageHeader title="People" description="What the people you follow share, and who follows you." />
      <div className="max-w-3xl">
        <Tabs
          value={activeTab}
          onValueChange={(next) => setSearchParams({ tab: next }, { replace: true })}
        >
          <TabsList ref={tabList} className="mb-6 w-full justify-start overflow-x-auto sm:max-w-lg">
            {TABS.map((tab) => (
              <TabsTrigger key={tab.id} value={tab.id} className="shrink-0 px-3 sm:px-4">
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
          <TabsContent value="ranking">
            {activeTab === 'ranking' && <Ranking />}
          </TabsContent>
        </Tabs>
      </div>
    </Page>
  );
}
