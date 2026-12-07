import { WorkspaceSkeleton } from "@/components/shared/workspace-skeleton";

export default function RootLoading() {
  return (
    <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6 lg:px-8">
      <WorkspaceSkeleton />
    </div>
  );
}
