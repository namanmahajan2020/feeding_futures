import React, { Suspense, lazy, useState } from "react";
import { BrowserRouter, Routes, Route } from "react-router-dom";
import Footer from "./components/Footer.jsx";
import Navbar from "./components/Navbar.jsx";
import ScrollToTop from "./components/ScrollToTop.jsx";

const Home = lazy(() => import("./pages/Home.jsx"));
const Signup = lazy(() => import("./components/Signup.jsx"));
const Start = lazy(() => import("./pages/Start.jsx"));
const About = lazy(() => import("./pages/About.jsx"));
const Contact = lazy(() => import("./pages/Contact.jsx"));
const Profile = lazy(() => import("./pages/Profile.jsx"));
const FoodDonationForm = lazy(() => import("./components/FoodDonationForm.jsx"));

function App() {
  const [navActive, setNavActive] = useState(false);
  return (
    <BrowserRouter>
      <div className="flex min-h-screen flex-col">
        <ScrollToTop />
        <Navbar navActive={navActive} setNavActive={setNavActive} />
        <main className="flex flex-1 flex-col" aria-busy="false">
          <Suspense fallback={<div className="flex min-h-64 flex-1 items-center justify-center" role="status">Loading page…</div>}>
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/about" element={<About />} />
            <Route path="/contact" element={<Contact />} />
            <Route path="/profile" element={<Profile />} />
            <Route path="/signup" element={<Signup />} />
            <Route path="/start" element={<Start />} />
            <Route path="/foodDonationForm" element={<FoodDonationForm />} />
          </Routes>
          </Suspense>
        </main>
        <Footer />
      </div>
    </BrowserRouter>
  );
}

export default App;
