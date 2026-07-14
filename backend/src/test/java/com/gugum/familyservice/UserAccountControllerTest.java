package com.gugum.familyservice;

import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.gugum.familyservice.security.AppUser;
import com.gugum.familyservice.security.AppUserRepository;
import com.gugum.familyservice.security.UserRole;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class UserAccountControllerTest {

    @Autowired private MockMvc mockMvc;
    @Autowired private AppUserRepository users;
    @Autowired private PasswordEncoder passwordEncoder;

    @Test
    void authenticatedUserCanListUsers() throws Exception {
        users.save(new AppUser("listed-member@gugum.test", passwordEncoder.encode("correct-horse-battery-staple"), UserRole.MEMBER));

        mockMvc.perform(get("/api/users").with(user("owner@gugum.test").roles("OWNER")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[?(@.email == 'listed-member@gugum.test')].role").value("MEMBER"));
    }
}
