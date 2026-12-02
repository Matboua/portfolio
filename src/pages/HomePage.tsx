import type { ComponentProps } from 'react';
import Header from '../components/layout/Header';
import Footer from '../components/layout/Footer';
import HeroSection from '../components/sections/HeroSection';
import AboutSection from '../components/sections/AboutSection';
import ApplicationVideoSection from '../components/sections/ApplicationVideoSection';
import ProjectsSection from '../components/sections/ProjectsSection';
import SkillsSection from '../components/sections/SkillsSection';
import OtherSection from '../components/sections/OtherSection';

const HomePage = (chatRefs: ComponentProps<typeof HeroSection>) => {
  return (
    <div className="min-h-screen">
      
      <Header />
      <main>
        <HeroSection {...chatRefs} />
        <AboutSection />
        <ApplicationVideoSection />
        <ProjectsSection />
        <SkillsSection />
        <OtherSection />
      </main>
      <Footer />
    </div>
  );
};

export default HomePage;
