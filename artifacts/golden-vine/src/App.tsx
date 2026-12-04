import { Switch, Route, Router as WouterRouter, useLocation } from "wouter";
import { useEffect } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { HelmetProvider } from "react-helmet-async";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import NotFound from "@/pages/not-found";
import { Nav } from "@/components/Nav";
import { Footer } from "@/components/Footer";
import { BackToTop } from "@/components/BackToTop";

function ScrollToTop() {
  const [location] = useLocation();
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "instant" });
  }, [location]);
  return null;
}

// Page imports
import { Home } from "@/pages/Home";
import { Piercings } from "@/pages/Piercings";
import { Aftercare } from "@/pages/Aftercare";
import { Tattooists } from "@/pages/Tattooists";
import { TattooAftercare } from "@/pages/TattooAftercare";
import { Jewellery } from "@/pages/Jewellery";
import { Bvla } from "@/pages/Bvla";
import { Booking } from "@/pages/Booking";
import { Faqs } from "@/pages/Faqs";
import { About } from "@/pages/About";
import { Contact } from "@/pages/Contact";
import { Consent } from "@/pages/Consent";
import { Privacy } from "@/pages/Privacy";
import { Rewards } from "@/pages/Rewards";

const queryClient = new QueryClient();

function Router() {
  const [location] = useLocation();

  if (location === "/rewards") {
    return (
      <>
        <ScrollToTop />
        <Rewards />
      </>
    );
  }

  if (location === "/consent") {
    return (
      <>
        <ScrollToTop />
        <Consent />
      </>
    );
  }

  return (
    <div className="pt-24 md:pt-36 flex flex-col min-h-screen">
      <ScrollToTop />
      <Nav />
      <main className="flex-1 w-full max-w-[1400px] mx-auto px-4 md:px-8">
        <Switch>
          <Route path="/" component={Home} />
          <Route path="/piercings" component={Piercings} />
          <Route path="/tattooists" component={Tattooists} />
          <Route path="/aftercare/tattoo" component={TattooAftercare} />
          <Route path="/aftercare" component={Aftercare} />
          <Route path="/jewellery" component={Jewellery} />
          <Route path="/bvla" component={Bvla} />
          <Route path="/privacy" component={Privacy} />
          <Route path="/booking" component={Booking} />
          <Route path="/faqs" component={Faqs} />
          <Route path="/about" component={About} />
          <Route path="/contact" component={Contact} />
          <Route component={NotFound} />
        </Switch>
      </main>
      <Footer />
      <BackToTop />
    </div>
  );
}

interface AppProps {
  /** Used only when pre-rendering pages at build time. */
  ssrPath?: string;
  helmetContext?: object;
}

function App({ ssrPath, helmetContext }: AppProps = {}) {
  return (
    <HelmetProvider context={helmetContext}>
      <QueryClientProvider client={queryClient}>
        <TooltipProvider>
          <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, "")} ssrPath={ssrPath}>
            <Router />
          </WouterRouter>
          <Toaster />
        </TooltipProvider>
      </QueryClientProvider>
    </HelmetProvider>
  );
}

export default App;
