import { ReviewDesk } from "@/components/desk/review-desk";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/")({ component: Home });

function Home() {
  return <ReviewDesk />;
}
