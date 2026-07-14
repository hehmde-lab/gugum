package com.gugum.familyservice;

import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.gugum.familyservice.security.AppUser;
import com.gugum.familyservice.security.AppUserRepository;
import com.gugum.familyservice.security.UserRole;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class CollectionControllerTest {

    @Autowired private MockMvc mockMvc;
    @Autowired private ObjectMapper objectMapper;
    @Autowired private AppUserRepository users;
    @Autowired private PasswordEncoder passwordEncoder;

    @Test
    void collectionOwnerCanGrantContributorAccessByEmail() throws Exception {
        users.save(new AppUser("member@gugum.test", passwordEncoder.encode("correct-horse-battery-staple"), UserRole.MEMBER));

        String response = mockMvc.perform(post("/api/collections")
                        .with(user("owner@gugum.test").roles("OWNER"))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Private holiday\",\"description\":\"Only invited people\"}"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.canManage").value(true))
                .andReturn().getResponse().getContentAsString();
        long collectionId = objectMapper.readTree(response).get("id").asLong();

        String grantResponse = mockMvc.perform(post("/api/collections/{collectionId}/access/users", collectionId)
                        .with(user("owner@gugum.test").roles("OWNER"))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"email\":\"member@gugum.test\",\"permission\":\"CONTRIBUTE\"}"))
                .andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString();
        long grantId = objectMapper.readTree(grantResponse).get("id").asLong();

        mockMvc.perform(post("/api/collections/{collectionId}/access/users", collectionId)
                        .with(user("owner@gugum.test").roles("OWNER"))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"email\":\"member@gugum.test\",\"permission\":\"VIEW\"}"))
                .andExpect(status().isConflict());

        mockMvc.perform(get("/api/collections")
                        .with(user("member@gugum.test").roles("MEMBER")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[?(@.id == %d)].canContribute", collectionId).value(true));

        mockMvc.perform(delete("/api/collections/{collectionId}/access/{grantId}", collectionId, grantId)
                        .with(user("owner@gugum.test").roles("OWNER")))
                .andExpect(status().isNoContent());
    }
}
